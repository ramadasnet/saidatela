package com.saidatela.app.system

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import androidx.annotation.RequiresApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import com.saidatela.app.service.DnsVpnService

/** Snapshot of the connectivity relevant for heartbeats and timeline events. */
data class NetworkSnapshot(
    val type: String = "none",
    val ssid: String? = null,
    val vpnActive: Boolean = false,
    val vpnName: String? = null,
    val privateDnsNetwork: PrivateDnsNetwork? = null
)

/**
 * Observes the default network (type + wifi SSID) and third party VPNs. Saidatela's own DNS tunnel is not reported
 * as a VPN. Listeners are notified through `snapshot`; the callbacks `onWifiConnected` / `onVpnConnected` fire on
 * transitions so the caller can produce timeline events, and `onWifiLost` fires once when the default network stops
 * being Wi-Fi, so a later reconnection to the same SSID is reported again.
 */
class NetworkMonitor(
    private val context: Context,
    private val onWifiConnected: (ssid: String) -> Unit,
    private val onWifiLost: () -> Unit,
    private val onVpnConnected: (name: String) -> Unit,
    private val trackPrivateDns: () -> Boolean
) {
    private val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val vpnNames = VpnNameResolver(context)
    private val mutableSnapshot = MutableStateFlow(NetworkSnapshot())

    /** Latest connectivity snapshot. */
    val snapshot: StateFlow<NetworkSnapshot> = mutableSnapshot

    private var defaultCallback: ConnectivityManager.NetworkCallback? = null
    private var vpnCallback: ConnectivityManager.NetworkCallback? = null
    private var lastWifiSsid: String? = null
    private var lastWifiNetwork: Network? = null
    private var offWifi = false
    private var thirdPartyVpnActive = false

    /** Registers the network callbacks. */
    fun start() {
        if (defaultCallback != null) return

        val callback = if (Build.VERSION.SDK_INT >= 31) DefaultCallback(ConnectivityManager.NetworkCallback.FLAG_INCLUDE_LOCATION_INFO) else DefaultCallback()
        defaultCallback = callback
        try {
            connectivity.registerDefaultNetworkCallback(callback)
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
            connectivity.registerNetworkCallback(vpnRequest, vpn)
        } catch (ignored: Exception) {
            vpnCallback = null
        }

        refresh()
    }

    /** Unregisters the callbacks. */
    fun stop() {
        defaultCallback?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }
        vpnCallback?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }
        defaultCallback = null
        vpnCallback = null
    }

    /** Re-reads the current state (used at start and before each heartbeat). */
    fun refresh() {
        val active = connectivity.activeNetwork
        val capabilities = active?.let { connectivity.getNetworkCapabilities(it) }
        if (active != null && capabilities != null) {
            handleDefaultNetwork(active, capabilities)
        } else {
            mutableSnapshot.update { it.copy(type = "none", ssid = null) }
            leaveWifi()
        }
        if (trackPrivateDns()) updatePrivateDns(active?.let(connectivity::getLinkProperties)) else updatePrivateDns(null)
        handleVpnChange()
    }

    fun refreshPrivateDns() {
        if (trackPrivateDns()) updatePrivateDns(connectivity.activeNetwork?.let(connectivity::getLinkProperties)) else updatePrivateDns(null)
    }

    private fun updatePrivateDns(properties: LinkProperties?) {
        mutableSnapshot.update { it.copy(privateDnsNetwork = properties?.let(NextDns::privateDnsNetwork)) }
    }

    /** Updates the type / SSID from the default network capabilities and fires wifi transitions. */
    private fun handleDefaultNetwork(network: Network, capabilities: NetworkCapabilities) {
        val type = when {
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            else -> "other"
        }
        // On Android 12+ only the location-aware callback sees the SSID; getNetworkCapabilities() in refresh() redacts it.
        // Keep the SSID already read for the same network instead of clobbering it with null before each heartbeat.
        val ssid = if (type == "wifi") readSsid(capabilities) ?: lastWifiSsid.takeIf { network == lastWifiNetwork } else null
        mutableSnapshot.update { it.copy(type = type, ssid = ssid) }

        if (type == "wifi") {
            offWifi = false
            if (ssid != null) lastWifiNetwork = network
            if (ssid != null && ssid != lastWifiSsid) {
                lastWifiSsid = ssid
                onWifiConnected(ssid)
            }
        } else {
            leaveWifi()
        }
    }

    /** Forgets the current Wi-Fi and fires `onWifiLost` once per stretch off Wi-Fi (also the first one after start). */
    private fun leaveWifi() {
        lastWifiSsid = null
        lastWifiNetwork = null
        if (!offWifi) {
            offWifi = true
            onWifiLost()
        }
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

    /** Reads the SSID from the capabilities (Android 12+) or the WifiManager (older). Null when hidden. */
    @Suppress("DEPRECATION")
    private fun readSsid(capabilities: NetworkCapabilities): String? {
        val raw = if (Build.VERSION.SDK_INT >= 31) {
            (capabilities.transportInfo as? WifiInfo)?.ssid
        } else {
            val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            wifi?.connectionInfo?.ssid
        }
        val cleaned = raw?.trim()?.removeSurrounding("\"")
        return cleaned?.takeIf { it.isNotBlank() && it != "<unknown ssid>" && it != "0x" }
    }

    /** Default network callback; the flags constructor (Android 12+) asks for location info so the SSID is included. */
    private inner class DefaultCallback : ConnectivityManager.NetworkCallback {
        constructor() : super()

        @RequiresApi(31)
        constructor(flags: Int) : super(flags)

        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            handleDefaultNetwork(network, capabilities)
        }

        override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
            updatePrivateDns(linkProperties.takeIf { trackPrivateDns() })
        }

        override fun onLost(network: Network) {
            leaveWifi()
            mutableSnapshot.update { it.copy(type = "none", ssid = null, privateDnsNetwork = null) }
        }
    }

    companion object {
        const val VPN_NAME = "VPN"
    }
}
