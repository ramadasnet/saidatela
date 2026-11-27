package net.ramadasnet.saidatela.system

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.VpnService
import android.os.Build
import android.os.Process
import android.util.Log

/**
 * Resolves the display name of the third party VPN app behind an active VPN network (REQUIREMENTS: the timeline
 * shows the VPN name). Best effort and never crashing on any API level:
 *
 * 1. owner UID of the VPN network (`NetworkCapabilities.getOwnerUid`, public since Android 11) mapped to the app
 *    label through the PackageManager;
 * 2. best effort lookup of the installed VPN capable apps: when exactly one other app declares the VpnService
 *    service it is the only possible owner (this covers Android 10 and older, where no owner UID is available);
 * 3. null, so the caller can fall back to the generic "VPN" name.
 */
class VpnNameResolver(private val context: Context) {

    private val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    /** Display name of the third party VPN behind the given VPN networks, null when it cannot be resolved. */
    fun resolve(vpnNetworks: List<Network>): String? {
        for (network in vpnNetworks) {
            val name = ownerLabel(network)
            if (name != null) return name
        }
        return soleVpnAppLabel()
    }

    /** App label of the owner of a VPN network, null for Saidatela's own tunnel or when unavailable. */
    private fun ownerLabel(network: Network): String? {
        if (Build.VERSION.SDK_INT < 30) return null
        return try {
            val owner = connectivity.getNetworkCapabilities(network)?.ownerUid ?: return null
            if (owner == Process.INVALID_UID || owner == Process.myUid()) return null
            labelForUid(owner)
        } catch (error: Exception) {
            Log.d(TAG, "VPN owner lookup failed: ${error.message}")
            null
        }
    }

    /** Label of the single installed VPN capable app that is not us, null when there is no unambiguous candidate. */
    private fun soleVpnAppLabel(): String? {
        return try {
            val services = context.packageManager.queryIntentServices(Intent(VpnService.SERVICE_INTERFACE), 0)
            val packages = services.mapNotNull { it.serviceInfo?.packageName }
                .filter { it != context.packageName }
                .distinct()
            if (packages.size != 1) return null
            labelForPackage(packages.first())
        } catch (error: Exception) {
            Log.d(TAG, "VPN app lookup failed: ${error.message}")
            null
        }
    }

    /** App label of the given package, null when the package or its label is unknown. */
    private fun labelForPackage(packageName: String): String? {
        return try {
            @Suppress("DEPRECATION")
            val info = context.packageManager.getApplicationInfo(packageName, 0)
            context.packageManager.getApplicationLabel(info).toString().trim().ifBlank { null }
        } catch (error: Exception) {
            null
        }
    }

    /** App label of the first non-own package belonging to a UID, null when unresolvable. */
    private fun labelForUid(uid: Int): String? {
        val packages = try {
            context.packageManager.getPackagesForUid(uid)
        } catch (error: Exception) {
            null
        } ?: return null
        return packages.firstOrNull { it != context.packageName }?.let { labelForPackage(it) }
    }

    companion object {
        private const val TAG = "VpnNameResolver"
    }
}
