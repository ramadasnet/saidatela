package com.saidatela.app.system

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.os.Build
import com.saidatela.app.data.model.NextDnsConfig

internal object NextDns {
    fun enabledCode(config: NextDnsConfig?): String? =
        config?.takeIf { it.enabled }?.code?.trim()?.takeIf { it.isNotEmpty() }

    fun privateDnsHostname(context: Context): String? {
        if (Build.VERSION.SDK_INT < 28) return null
        val connectivity = context.getSystemService(ConnectivityManager::class.java) ?: return null
        return privateDnsHostname(connectivity.activeNetwork?.let(connectivity::getLinkProperties))
    }

    fun privateDnsHostname(properties: LinkProperties?): String? =
        if (Build.VERSION.SDK_INT >= 28 && properties?.isPrivateDnsActive == true) properties.privateDnsServerName else null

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
