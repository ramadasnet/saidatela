package net.ramadasnet.saidatela.system

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.os.Looper
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest as FusedLocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import net.ramadasnet.saidatela.BuildConfig
import net.ramadasnet.saidatela.data.api.DeviceApi
import net.ramadasnet.saidatela.data.model.LocationRequest
import net.ramadasnet.saidatela.data.store.AutoLocationFix
import net.ramadasnet.saidatela.data.store.QueueStore

/** Reports manual fixes and manages balanced-power automatic updates while the monitor service is alive. */
class LocationReporter(
    private val context: Context,
    private val api: DeviceApi,
    private val permissions: PermissionChecker,
    private val queueStore: QueueStore,
    private val scope: CoroutineScope
) {
    private val client by lazy { LocationServices.getFusedLocationProviderClient(context) }
    @Volatile
    private var autoEnabled = false
    private val autoMutex = Mutex()

    private val autoCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            if (!autoEnabled) return
            // A batch can hold several fixes; only the newest one is worth reporting.
            val location = result.lastLocation ?: return
            scope.launch { reportAuto(location) }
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
                api.sendLocation(
                    LocationRequest(
                        latitude = location.latitude,
                        longitude = location.longitude,
                        accuracyMeters = if (location.hasAccuracy()) location.accuracy.toDouble() else null,
                        at = Instant.ofEpochMilli(location.time).toString(),
                        trigger = "manual"
                    )
                )
                // The server compares automatic fixes against its latest position, so the movement baseline follows it.
                val accuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else 0.0
                val previous = queueStore.lastAutoLocation()
                queueStore.setLastAutoLocation(AutoLocationFix(previous?.at ?: 0L, location.latitude, location.longitude, accuracy))
            }
            Result.success(Unit)
        } catch (error: Exception) {
            Result.failure(error)
        }
    }

    /** Starts or stops passive balanced-power updates; the monitor foreground service keeps this callback alive. */
    @SuppressLint("MissingPermission")
    fun syncAutoTracking(enabled: Boolean) {
        if (!enabled || !permissions.hasFineLocation() || !permissions.hasBackgroundLocation()) {
            autoEnabled = false
            client.removeLocationUpdates(autoCallback)
            return
        }
        if (autoEnabled) return
        autoEnabled = true
        val request = FusedLocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, AutoLocationGuard.MIN_INTERVAL_MILLIS)
            .setMinUpdateIntervalMillis(AutoLocationGuard.MIN_INTERVAL_MILLIS)
            .setMinUpdateDistanceMeters(AutoLocationGuard.MIN_DISTANCE_METERS.toFloat())
            .setMaxUpdateDelayMillis(15 * 60_000L)
            .build()
        client.requestLocationUpdates(request, autoCallback, Looper.getMainLooper())
            .addOnFailureListener { autoEnabled = false }
    }

    /** Applies the persisted interval and movement guard before sending an automatic fix. */
    private suspend fun reportAuto(location: Location) {
        autoMutex.withLock {
            if (!autoEnabled || !permissions.hasFineLocation() || !permissions.hasBackgroundLocation()) return
            val now = System.currentTimeMillis()
            val accuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else 0.0
            val previous = queueStore.lastAutoLocation()
            if (!AutoLocationGuard.shouldSend(now, previous, location.latitude, location.longitude, accuracy)) return
            try {
                val response = api.sendLocation(
                    LocationRequest(
                        latitude = location.latitude,
                        longitude = location.longitude,
                        accuracyMeters = if (location.hasAccuracy()) accuracy else null,
                        at = Instant.ofEpochMilli(location.time.takeIf { it > 0 } ?: now).toString(),
                        trigger = "auto"
                    )
                )
                // Only an accepted fix becomes the baseline: the server may have ignored it.
                if (!response.ignored) {
                    queueStore.setLastAutoLocation(AutoLocationFix(now, location.latitude, location.longitude, accuracy))
                }
            } catch (error: Exception) {
                // Do not advance the guard when the report was not accepted by the API.
            }
        }
    }

    /** Fresh fix with a timeout, falling back to the last known location. */
    @SuppressLint("MissingPermission")
    private suspend fun fetch(): Location? {
        val timeoutMillis = BuildConfig.LOCATION_TIMEOUT_SECONDS * 1000L
        val fresh = withTimeoutOrNull(timeoutMillis) {
            try {
                val request = CurrentLocationRequest.Builder()
                    .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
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
}
