package com.saidatela.app.system

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Address
import android.location.Geocoder
import android.location.Location
import android.os.Build
import android.os.Looper
import android.os.SystemClock
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest as FusedLocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import java.time.Instant
import kotlin.coroutines.resume
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import com.saidatela.app.BuildConfig
import com.saidatela.app.data.api.DeviceApi
import com.saidatela.app.data.model.LocationRequest
import com.saidatela.app.data.store.AutoLocationFix
import com.saidatela.app.data.store.QueueStore
import com.saidatela.app.domain.LocationFix

/** Reports manual fixes and manages balanced-power automatic updates while the monitor service is alive. */
class LocationReporter(
    private val context: Context,
    private val api: DeviceApi,
    private val permissions: PermissionChecker,
    private val queueStore: QueueStore,
    private val scope: CoroutineScope,
    private val routineIntervalMillis: (Long) -> Long
) {
    private val client by lazy { LocationServices.getFusedLocationProviderClient(context) }

    /** Devices without GPS hardware (laptops, many tablets) can only produce network based fixes. */
    private val hasGps: Boolean by lazy { context.packageManager.hasSystemFeature(PackageManager.FEATURE_LOCATION_GPS) }
    @Volatile
    private var autoCallback: LocationCallback? = null
    @Volatile
    private var autoBlocked = false
    private var autoIntervalMillis = 0L
    private val autoMutex = Mutex()
    private var enforcementCallback: LocationCallback? = null
    private val enforcementRetry = LocationRegistrationRetry()
    @Volatile
    private var latestEnforcementFix: LocationFix? = null
    val enforcementFix: LocationFix?
        get() = latestEnforcementFix?.takeIf { permissions.hasFineLocation() && permissions.hasBackgroundLocation() }

    @SuppressLint("MissingPermission")
    fun syncEnforcementTracking(enabled: Boolean) {
        if (!enabled || !permissions.hasFineLocation() || !permissions.hasBackgroundLocation()) {
            enforcementCallback?.let { client.removeLocationUpdates(it) }
            enforcementCallback = null
            latestEnforcementFix = null
            enforcementRetry.reset()
            return
        }
        if (enforcementCallback != null || !enforcementRetry.isReady(SystemClock.elapsedRealtime())) return
        val callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                if (enforcementCallback !== this) return
                val fix = result.lastLocation ?: return
                latestEnforcementFix = if (fix.hasAccuracy()) LocationFix(fix.latitude, fix.longitude, fix.accuracy.toDouble(), Instant.ofEpochMilli(fix.time)) else null
            }
        }
        enforcementCallback = callback
        val request = FusedLocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 10_000L).setMaxUpdateAgeMillis(0).build()
        fun registrationFailed() {
            if (enforcementCallback === callback) {
                enforcementCallback = null
                latestEnforcementFix = null
                enforcementRetry.failed(SystemClock.elapsedRealtime())
            }
        }
        try {
            client.requestLocationUpdates(request, callback, Looper.getMainLooper())
                .addOnSuccessListener { if (enforcementCallback === callback) enforcementRetry.reset() }
                .addOnFailureListener { registrationFailed() }
        } catch (_: SecurityException) {
            registrationFailed()
        }
    }

    /**
     * Requests a location and sends it. Returns a failure with a human readable message when the permission is
     * missing or no fix could be obtained within the timeout.
     */
    suspend fun report(): Result<Unit> {
        if (!permissions.hasFineLocation()) {
            return Result.failure(IllegalStateException("Location permission denied"))
        }
        val location = fetch() ?: return Result.failure(IllegalStateException("No location fix available"))
        return try {
            // Same lock as automatic reports, so the saved baseline always matches the order the server saw.
            autoMutex.withLock {
                val response = api.sendLocation(
                    LocationRequest(
                        latitude = location.latitude,
                        longitude = location.longitude,
                        accuracyMeters = if (location.hasAccuracy()) location.accuracy.toDouble() else null,
                        at = Instant.ofEpochMilli(location.time).toString(),
                        trigger = "manual",
                        address = address(location)
                    )
                )
                // The server compares automatic fixes against its latest position, so the movement baseline follows it.
                if (!response.ignored) {
                    val accuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else 0.0
                    val previous = queueStore.lastAutoLocation()
                    queueStore.setLastAutoLocation(AutoLocationFix(previous?.at ?: 0L, location.latitude, location.longitude, accuracy))
                }
            }
            Result.success(Unit)
        } catch (error: Exception) {
            Result.failure(error)
        }
    }

    @Synchronized
    fun applyAutoTrackingState(enabled: Boolean) {
        autoBlocked = false
        syncAutoTracking(enabled)
    }

    @Synchronized
    fun refreshAutoTrackingCadence() {
        if (autoCallback != null) syncAutoTracking(true)
    }

    /** Starts or stops passive balanced-power updates; the monitor foreground service keeps this callback alive. */
    @SuppressLint("MissingPermission")
    @Synchronized
    fun syncAutoTracking(enabled: Boolean) {
        if (!enabled || autoBlocked || !permissions.hasFineLocation() || !permissions.hasBackgroundLocation()) {
            stopAutoTracking()
            return
        }
        val interval = routineIntervalMillis(AutoLocationGuard.MIN_INTERVAL_MILLIS)
        if (autoCallback != null && autoIntervalMillis == interval) return
        stopAutoTracking()
        val callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                if (autoCallback !== this) return
                // A batch can hold several fixes; only the newest one is worth reporting.
                val location = result.lastLocation ?: return
                val callback = this
                scope.launch { reportAuto(location, callback) }
            }
        }
        autoCallback = callback
        autoIntervalMillis = interval
        val request = autoLocationRequest(interval)
        fun registrationFailed() {
            synchronized(this) {
                if (autoCallback === callback) autoCallback = null
            }
        }
        try {
            client.requestLocationUpdates(request, callback, Looper.getMainLooper())
                .addOnFailureListener { registrationFailed() }
        } catch (_: SecurityException) {
            registrationFailed()
        }
    }

    private fun stopAutoTracking() {
        val callback = autoCallback ?: return
        autoCallback = null
        client.removeLocationUpdates(callback)
    }

    /** Applies the persisted interval and movement guard before sending an automatic fix. */
    private suspend fun reportAuto(location: Location, callback: LocationCallback) {
        autoMutex.withLock {
            if (autoCallback !== callback || !permissions.hasFineLocation() || !permissions.hasBackgroundLocation()) return
            val now = System.currentTimeMillis()
            val accuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else 0.0
            val previous = queueStore.lastAutoLocation()
            val interval = routineIntervalMillis(AutoLocationGuard.MIN_INTERVAL_MILLIS)
            if (!AutoLocationGuard.shouldSend(now, previous, location.latitude, location.longitude, accuracy, interval)) return
            try {
                val address = address(location)
                if (autoCallback !== callback) return
                val response = api.sendLocation(
                    LocationRequest(
                        latitude = location.latitude,
                        longitude = location.longitude,
                        accuracyMeters = if (location.hasAccuracy()) accuracy else null,
                        at = Instant.ofEpochMilli(location.time.takeIf { it > 0 } ?: now).toString(),
                        trigger = "auto",
                        address = address
                    )
                )
                if (response.ignored && response.reason in listOf("plan", "privacy_mode")) {
                    autoBlocked = true
                    syncAutoTracking(false)
                }
                // Only an accepted fix becomes the baseline: the server may have ignored it.
                if (!response.ignored) {
                    queueStore.setLastAutoLocation(AutoLocationFix(now, location.latitude, location.longitude, accuracy))
                }
            } catch (error: Exception) {
                // Do not advance the guard when the report was not accepted by the API.
            }
        }
    }

    /** Free platform reverse geocoding; a slow or unavailable provider leaves the server to resolve it. */
    @Suppress("DEPRECATION")
    private suspend fun address(location: Location): String? {
        if (!Geocoder.isPresent()) return null
        return withTimeoutOrNull(4_000L) {
            suspendCancellableCoroutine { continuation ->
                fun finish(addresses: List<Address>) {
                    val first = addresses.firstOrNull()
                    val street = listOfNotNull(first?.thoroughfare, first?.subThoroughfare).filter { it.isNotBlank() }.joinToString(" ")
                    val short = listOfNotNull(street.takeIf { it.isNotBlank() }, first?.locality).filter { it.isNotBlank() }.joinToString(", ")
                    val result = short.takeIf { it.isNotBlank() } ?: first?.getAddressLine(0)
                    if (continuation.isActive) continuation.resume(result?.take(200))
                }
                try {
                    val geocoder = Geocoder(context)
                    if (Build.VERSION.SDK_INT >= 33) {
                        geocoder.getFromLocation(location.latitude, location.longitude, 1, object : Geocoder.GeocodeListener {
                            override fun onGeocode(addresses: MutableList<Address>) = finish(addresses)
                            override fun onError(errorMessage: String?) = finish(emptyList())
                        })
                    } else {
                        scope.launch(Dispatchers.IO) {
                            val addresses = try { geocoder.getFromLocation(location.latitude, location.longitude, 1).orEmpty() } catch (_: Exception) { emptyList() }
                            finish(addresses)
                        }
                    }
                } catch (_: Exception) {
                    finish(emptyList())
                }
            }
        }
    }

    /** Fresh fix with a timeout, falling back to the last known location. */
    @SuppressLint("MissingPermission")
    private suspend fun fetch(): Location? {
        val timeoutMillis = BuildConfig.LOCATION_TIMEOUT_SECONDS * 1000L
        val fresh = withTimeoutOrNull(timeoutMillis) {
            try {
                // HIGH_ACCURACY waits on a GPS fix that GPS-less devices can never produce; balanced returns a
                // network fix quickly there and behaves the same as before on phones.
                val request = CurrentLocationRequest.Builder()
                    .setPriority(if (hasGps) Priority.PRIORITY_HIGH_ACCURACY else Priority.PRIORITY_BALANCED_POWER_ACCURACY)
                    .setDurationMillis(timeoutMillis)
                    .setMaxUpdateAgeMillis(60_000L)
                    .build()
                client.getCurrentLocation(request, CancellationTokenSource().token).await()
            } catch (error: Exception) {
                null
            }
        }
        if (fresh != null) return fresh
        return try {
            client.lastLocation.await()
        } catch (error: Exception) {
            null
        }
    }

    companion object {
        internal fun autoLocationRequest(interval: Long): FusedLocationRequest =
            FusedLocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, interval)
                .setMinUpdateIntervalMillis(interval)
                .setMaxUpdateDelayMillis(3 * interval)
                .build()
    }
}
