package net.ramadasnet.chapperone.system

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import java.time.Instant
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import net.ramadasnet.chapperone.BuildConfig
import net.ramadasnet.chapperone.data.api.DeviceApi
import net.ramadasnet.chapperone.data.model.LocationRequest

/** Obtains a fresh high accuracy fix and reports it with POST /api/device/location. */
class LocationReporter(
    private val context: Context,
    private val api: DeviceApi,
    private val permissions: PermissionChecker
) {
    private val client by lazy { LocationServices.getFusedLocationProviderClient(context) }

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
            api.sendLocation(
                LocationRequest(
                    latitude = location.latitude,
                    longitude = location.longitude,
                    accuracyMeters = if (location.hasAccuracy()) location.accuracy.toDouble() else null,
                    at = Instant.ofEpochMilli(location.time).toString()
                )
            )
            Result.success(Unit)
        } catch (error: Exception) {
            Result.failure(error)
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
