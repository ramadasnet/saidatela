package net.ramadasnet.saidatela.domain

import java.time.Duration
import java.time.Instant
import net.ramadasnet.saidatela.data.model.LocationSchedule
import net.ramadasnet.saidatela.system.AutoLocationGuard

data class LocationFix(val latitude: Double, val longitude: Double, val accuracyMeters: Double, val at: Instant) {
    fun isInside(rule: LocationSchedule, now: Instant): Boolean {
        val age = Duration.between(at, now)
        if (age.isNegative || age >= Duration.ofMinutes(1)) return false
        if (accuracyMeters <= 0 || accuracyMeters > minOf(100.0, rule.radiusMeters / 2.0)) return false
        val distance = AutoLocationGuard.distanceMeters(latitude, longitude, rule.latitude, rule.longitude)
        return distance + accuracyMeters <= rule.radiusMeters
    }
}
