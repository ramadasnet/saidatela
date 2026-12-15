package com.saidatela.app.system

/** Stabilizes Wi-Fi observations before they reach the timeline or its heartbeat baseline. */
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
    private var pendingSince = 0L

    fun observe(connection: Connection, now: Long): Update {
        val wifi = connection.type == "wifi"
        val ssid = connection.ssid
        val key = when {
            !wifi && onWifi != false -> "off"
            wifi && ssid != null && lastSsid != null && ssid != lastSsid -> "wifi:$ssid"
            else -> null
        }
        if (key != pendingKey) {
            pendingKey = key
            pendingSince = now
        }
        if (key != null) {
            val remaining = STABILITY_MILLIS - (now - pendingSince)
            if (remaining > 0) return Update(heartbeat = null, recheckInMillis = remaining)
        }

        val lost = !wifi && onWifi != false
        val connected = ssid?.takeIf { wifi && it != lastSsid }
        onWifi = wifi
        if (!wifi) lastSsid = null else if (ssid != null) lastSsid = ssid
        return Update(connection, connected, lost)
    }

    companion object {
        private const val STABILITY_MILLIS = 30_000L

        fun ssidFromAndroid(raw: String): String? =
            raw.takeUnless { it.equals("<unknown ssid>", ignoreCase = true) || it == "0x" }
                ?.removeSurrounding("\"")?.takeIf { it.isNotEmpty() }
    }
}
