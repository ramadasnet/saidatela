package com.saidatela.app.system

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.os.Build
import android.provider.Settings
import com.saidatela.app.data.model.NextDnsConfig

/** An observed default network, whose active Private DNS hostname may be absent. */
data class PrivateDnsNetwork(val hostname: String?)

internal object NextDns {
    enum class TunnelAction { KEEP, START, STOP }

    fun enabledCode(config: NextDnsConfig?): String? =
        config?.takeIf { it.enabled }?.code?.trim()?.takeIf { it.isNotEmpty() }

    fun privateDnsNetwork(context: Context): PrivateDnsNetwork? {
        val connectivity = context.getSystemService(ConnectivityManager::class.java) ?: return null
        return connectivity.activeNetwork?.let(connectivity::getLinkProperties)?.let(::privateDnsNetwork)
    }

    fun privateDnsNetwork(properties: LinkProperties): PrivateDnsNetwork =
        PrivateDnsNetwork(if (Build.VERSION.SDK_INT >= 28 && properties.isPrivateDnsActive) properties.privateDnsServerName else null)

    fun matchesActiveOrConfigured(context: Context, code: String): Boolean =
        protectPrivateDns(code, privateDnsNetwork(context)) {
            if (Build.VERSION.SDK_INT < 28) return@protectPrivateDns null
            try {
                val resolver = context.contentResolver
                configuredHostname(Settings.Global.getString(resolver, "private_dns_mode")) {
                    Settings.Global.getString(resolver, "private_dns_specifier")
                }
            } catch (ignored: SecurityException) {
                null
            }
        }

    fun configuredHostname(mode: String?, specifier: () -> String?): String? =
        if (mode == "hostname") specifier() else null

    fun protectPrivateDns(code: String?, network: PrivateDnsNetwork?, configuredHostname: () -> String?): Boolean =
        code != null && matches(code, if (network == null) configuredHostname() else network.hostname)

    fun tunnelAction(code: String?, network: PrivateDnsNetwork?): TunnelAction = when {
        code == null -> TunnelAction.STOP
        network == null -> TunnelAction.KEEP
        matches(code, network.hostname) -> TunnelAction.STOP
        else -> TunnelAction.START
    }

    fun matches(code: String?, hostname: String?): Boolean {
        if (code.isNullOrBlank() || hostname == null) return false
        val suffix = ".dns.nextdns.io"
        if (!hostname.trimEnd('.').endsWith(suffix, ignoreCase = true)) return false
        val provider = hostname.trimEnd('.').dropLast(suffix.length)
        return provider.equals(code, ignoreCase = true) ||
            (provider.length > code.length + 1 && provider.endsWith("-$code", ignoreCase = true))
    }

    fun mode(code: String?, hostname: String?, tunnelRunning: Boolean): String = when {
        code == null -> "none"
        matches(code, hostname) -> "private_dns"
        tunnelRunning -> "vpn"
        else -> "none"
    }
}
