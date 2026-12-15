package com.saidatela.app.system

import android.content.Context
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.RequiresApi
import androidx.core.location.LocationManagerCompat
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import com.saidatela.app.service.DnsVpnService

/** Snapshot of the connectivity relevant for heartbeats and timeline events. */
data class NetworkSnapshot(
    val type: String? = null,
    val ssid: String? = null,
    val vpnActive: Boolean = false,
    val vpnName: String? = null,
    val privateDnsNetwork: PrivateDnsNetwork? = null,
    val wifiAwaySince: Long? = null
)

/**
 * Observes the default network (type + wifi SSID) and third party VPNs. Saidatela's own DNS tunnel is not reported
 * as a VPN. Listeners are notified through `snapshot`; the callbacks `onWifiConnected` / `onVpnConnected` fire on
 * transitions so the caller can produce timeline events. The Wi-Fi callbacks and heartbeat snapshot use stabilized
 * observations of the default network.
 */
class NetworkMonitor(
    private val context: Context,
    private val onWifiConnected: (ssid: String, at: Instant) -> Unit,
    private val onWifiLost: () -> Unit,
    private val onVpnConnected: (name: String) -> Unit,
    private val trackPrivateDns: () -> Boolean
) {
    private val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    private val location = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    private val permissions = PermissionChecker(context)
    private val handler = Handler(Looper.getMainLooper())
    private val refreshDefault = Runnable { refreshDefaultNetwork() }
    private val retrySsid = Runnable { refreshDefaultNetwork() }
    private val timeline = WifiTimeline()
    private val vpnNames = VpnNameResolver(context)
    private val mutableSnapshot = MutableStateFlow(NetworkSnapshot())

    /** Latest connectivity snapshot. */
    val snapshot: StateFlow<NetworkSnapshot> = mutableSnapshot

    private var defaultCallback: ConnectivityManager.NetworkCallback? = null
    private var vpnCallback: ConnectivityManager.NetworkCallback? = null
    private var callbackWifi: Pair<Network, WifiInfo>? = null
    private var namedWifi: NamedWifi? = null
    private var ssidRetryNetwork: Network? = null
    private var thirdPartyVpnActive = false
    private var running = false

    /** Registers the network callbacks. */
    fun start() {
        if (running) return
        running = true

        val callback = if (Build.VERSION.SDK_INT >= 31) DefaultCallback(ConnectivityManager.NetworkCallback.FLAG_INCLUDE_LOCATION_INFO) else DefaultCallback()
        defaultCallback = callback
        try {
            connectivity.registerDefaultNetworkCallback(callback, handler)
        } catch (ignored: Exception) {
            defaultCallback = null
        }

        val vpnRequest = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_VPN)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            .build()
        val vpn = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                handleVpnChange()
            }

            override fun onLost(network: Network) {
                handleVpnChange()
            }
        }
        vpnCallback = vpn
        try {
            connectivity.registerNetworkCallback(vpnRequest, vpn, handler)
        } catch (ignored: Exception) {
            vpnCallback = null
        }

        refresh()
    }

    /** Unregisters the callbacks. */
    fun stop() {
        running = false
        defaultCallback?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }
        vpnCallback?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }
        defaultCallback = null
        vpnCallback = null
        handler.removeCallbacks(refreshDefault)
        handler.removeCallbacks(retrySsid)
    }

    /**
     * Re-reads the current state (used at start and before each heartbeat). Must run on the main thread. A heartbeat
     * after a doze also commits a Wi-Fi transition whose stability window elapsed while the delayed recheck (which
     * only counts awake time) was paused. No-op once stopped.
     */
    fun refresh() {
        if (!running) return
        val active = refreshDefaultNetwork()
        if (trackPrivateDns()) updatePrivateDns(active?.let(connectivity::getLinkProperties)) else updatePrivateDns(null)
        handleVpnChange()
    }

    fun refreshPrivateDns() {
        if (trackPrivateDns()) updatePrivateDns(connectivity.activeNetwork?.let(connectivity::getLinkProperties)) else updatePrivateDns(null)
    }

    private fun updatePrivateDns(properties: LinkProperties?) {
        mutableSnapshot.update { it.copy(privateDnsNetwork = properties?.let(NextDns::privateDnsNetwork)) }
    }

    private fun refreshDefaultNetwork(): Network? {
        handler.removeCallbacks(refreshDefault)
        val active = connectivity.activeNetwork
        val capabilities = active?.let(connectivity::getNetworkCapabilities)
        val type = when {
            capabilities == null -> "none"
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            else -> "other"
        }
        val ssid = if (type == "wifi" && active != null) readSsid(active) else null
        if (type != "wifi") {
            ssidRetryNetwork = null
            handler.removeCallbacks(retrySsid)
        } else if (ssid == null && ssidRetryNetwork != active) {
            ssidRetryNetwork = active
            handler.removeCallbacks(retrySsid)
            handler.postDelayed(retrySsid, 1_000L)
        }
        val update = timeline.observe(WifiTimeline.Connection(type, ssid), SystemClock.elapsedRealtime(), System.currentTimeMillis())
        mutableSnapshot.update { it.copy(type = update.heartbeat?.type, ssid = update.heartbeat?.ssid, wifiAwaySince = update.wifiAwaySince) }
        if (update.lostWifi) onWifiLost()
        val connectedAt = update.connectedAt
        if (update.connectedSsid != null && connectedAt != null) onWifiConnected(update.connectedSsid, Instant.ofEpochMilli(connectedAt))
        update.recheckInMillis?.let { handler.postDelayed(refreshDefault, it) }
        return active
    }

    /** Detects third party VPNs (anything with the VPN transport that is not our own tunnel). */
    private fun handleVpnChange() {
        val ownTunnel = DnsVpnService.isRunning
        val vpnNetworks = connectivity.allNetworks.filter { network ->
            connectivity.getNetworkCapabilities(network)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
        }
        // When our own tunnel is up it accounts for one VPN network; anything beyond that is a third party VPN.
        val thirdParty = if (ownTunnel) vpnNetworks.size > 1 else vpnNetworks.isNotEmpty()
        // Resolve the VPN app name at runtime (owner UID -> app label), falling back to the generic "VPN" name.
        val name = if (thirdParty) vpnNames.resolve(vpnNetworks) ?: VPN_NAME else null
        mutableSnapshot.update { it.copy(vpnActive = thirdParty, vpnName = name) }

        if (thirdParty && !thirdPartyVpnActive) {
            onVpnConnected(name ?: VPN_NAME)
        }
        thirdPartyVpnActive = thirdParty
    }

    private data class NamedWifi(val network: Network, val bssid: String?, val ssid: String)

    @Suppress("DEPRECATION")
    private fun readSsid(network: Network): String? {
        if (!permissions.hasFineLocation() || !LocationManagerCompat.isLocationEnabled(location)) {
            namedWifi = null
            return null
        }
        val info = callbackWifi?.takeIf { it.first == network }?.second
        val bssid = info?.usableBssid()
        val ssid = info?.ssid?.let(WifiTimeline::ssidFromAndroid)
        if (ssid != null) {
            namedWifi = NamedWifi(network, bssid, ssid)
            return ssid
        }
        val fallback = runCatching { wifi?.connectionInfo }.getOrNull()
        val fallbackBssid = fallback?.usableBssid()
        val fallbackSsid = fallback?.ssid?.let(WifiTimeline::ssidFromAndroid)
        if (fallbackSsid != null && (bssid == null || bssid == fallbackBssid)) {
            namedWifi = NamedWifi(network, fallbackBssid, fallbackSsid)
            return fallbackSsid
        }
        return namedWifi?.takeIf {
            if (bssid != null) bssid == it.bssid else network == it.network
        }?.ssid
    }

    private fun WifiInfo.usableBssid(): String? = bssid?.takeUnless {
        it.isBlank() || it == "02:00:00:00:00:00" || it == "00:00:00:00:00:00"
    }

    /** Default network callback; the flags constructor (Android 12+) asks for location info so the SSID is included. */
    private inner class DefaultCallback : ConnectivityManager.NetworkCallback {
        constructor() : super()

        @RequiresApi(31)
        constructor(flags: Int) : super(flags)

        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            if (defaultCallback !== this) return
            callbackWifi = if (Build.VERSION.SDK_INT >= 31) (capabilities.transportInfo as? WifiInfo)?.let { network to it } else null
            // Reconcile against the current default after the callback, not a possibly superseded callback network.
            handler.post(refreshDefault)
        }

        override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
            if (defaultCallback === this) updatePrivateDns(linkProperties.takeIf { trackPrivateDns() })
        }

        override fun onLost(network: Network) {
            if (defaultCallback !== this) return
            if (callbackWifi?.first == network) callbackWifi = null
            handler.post {
                if (defaultCallback === this) {
                    refreshDefaultNetwork()
                    refreshPrivateDns()
                }
            }
        }
    }

    companion object {
        const val VPN_NAME = "VPN"
    }
}
