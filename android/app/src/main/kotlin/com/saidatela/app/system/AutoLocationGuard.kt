package com.saidatela.app.system

import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import com.saidatela.app.data.store.AutoLocationFix

/** Client-side copy of the server's five-minute and meaningful-movement automatic location guard. */
object AutoLocationGuard {
    const val MIN_INTERVAL_MILLIS = 5 * 60_000L
    const val MIN_DISTANCE_METERS = 100.0

    fun shouldSend(now: Long, previous: AutoLocationFix?, latitude: Double, longitude: Double, accuracyMeters: Double, intervalMillis: Long = MIN_INTERVAL_MILLIS): Boolean {
        if (previous != null && now - previous.at < intervalMillis) return false
        if (previous == null) return true
        return distanceMeters(previous.latitude, previous.longitude, latitude, longitude) >
            maxOf(MIN_DISTANCE_METERS, previous.accuracyMeters + accuracyMeters)
    }

    fun distanceMeters(firstLatitude: Double, firstLongitude: Double, secondLatitude: Double, secondLongitude: Double): Double {
        val radians = Math.PI / 180.0
        val latitude = (secondLatitude - firstLatitude) * radians
        val longitude = (secondLongitude - firstLongitude) * radians
        val first = firstLatitude * radians
        val second = secondLatitude * radians
        val a = sin(latitude / 2) * sin(latitude / 2) + cos(first) * cos(second) * sin(longitude / 2) * sin(longitude / 2)
        return 6_371_000.0 * 2 * asin(sqrt(min(1.0, a)))
    }
}
