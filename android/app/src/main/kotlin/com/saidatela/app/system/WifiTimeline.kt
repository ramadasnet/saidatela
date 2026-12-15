package com.saidatela.app.system

/**
 * Stabilizes Wi-Fi observations before they reach the timeline or its heartbeat baseline. Times come from
 * `SystemClock.elapsedRealtime()`, which keeps running in deep sleep, so a transition that stayed pending while the
 * device slept is committed by the next observation of any kind instead of waiting for an awake-time recheck.
 */
internal class WifiTimeline {
    data class Connection(val type: String, val ssid: String?)
    data class Update(
        val heartbeat: Connection?,
        val connectedSsid: String? = null,
        val lostWifi: Boolean = false,
        val recheckInMillis: Long? = null
    )

    private var onWifi: Boolean? = null
    private var lastSsid: String? = null
    private var pendingKey: String? = null
    private var pendingConnection: Connection? = null
    private var pendingSince = 0L

    fun observe(connection: Connection, now: Long): Update {
        // A pending transition that already lasted the whole window (e.g. while asleep) is committed before this one.
        val matured = pendingConnection?.takeIf { now - pendingSince >= STABILITY_MILLIS }
        if (matured != null && keyOf(connection) != pendingKey) {
            val first = commitPending(matured)
            val update = observe(connection, now)
            return update.copy(
                connectedSsid = update.connectedSsid ?: first.connectedSsid,
                lostWifi = update.lostWifi || first.lostWifi
            )
        }

        val key = keyOf(connection) ?: return commitPending(connection)
        if (key != pendingKey) {
            pendingKey = key
            pendingSince = now
        }
        pendingConnection = connection
        val remaining = STABILITY_MILLIS - (now - pendingSince)
        return if (remaining > 0) Update(heartbeat = null, recheckInMillis = remaining) else commitPending(connection)
    }

    private fun keyOf(connection: Connection): String? {
        val wifi = connection.type == "wifi"
        val ssid = connection.ssid
        return when {
            !wifi && onWifi != false -> "off"
            wifi && ssid != null && lastSsid != null && ssid != lastSsid -> "wifi:$ssid"
            else -> null
        }
    }

    private fun commitPending(connection: Connection): Update {
        pendingKey = null
        pendingConnection = null
        val wifi = connection.type == "wifi"
        val ssid = connection.ssid
        val lost = !wifi && onWifi != false
        val connected = ssid?.takeIf { wifi && it != lastSsid }
        onWifi = wifi
        if (!wifi) lastSsid = null else if (ssid != null) lastSsid = ssid
        return Update(connection, connected, lost)
    }

    companion object {
        private const val STABILITY_MILLIS = 60_000L

        fun ssidFromAndroid(raw: String): String? =
            raw.takeUnless { it.equals("<unknown ssid>", ignoreCase = true) || it == "0x" }
                ?.removeSurrounding("\"")?.takeIf { it.isNotEmpty() }
    }
}
