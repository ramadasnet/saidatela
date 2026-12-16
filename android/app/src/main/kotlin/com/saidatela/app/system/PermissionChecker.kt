package com.saidatela.app.system

import android.Manifest
import android.app.AppOpsManager
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.annotation.StringRes
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import com.saidatela.app.R
import com.saidatela.app.data.model.NextDnsConfig
import com.saidatela.app.service.AppAccessibilityService
import com.saidatela.app.service.SaidatelaDeviceAdminReceiver

/** Identifier of every permission / special access the app needs. */
enum class PermissionId(val wireId: String, @StringRes val consequence: Int, val required: Boolean = false) {
    USAGE_ACCESS("usage_access", R.string.permission_consequence_usage, required = true),
    ACCESSIBILITY("accessibility", R.string.permission_consequence_accessibility),
    OVERLAY("overlay", R.string.permission_consequence_overlay, required = true),
    DEVICE_ADMIN("device_admin", R.string.permission_consequence_device_admin),
    NOTIFICATIONS("notifications", R.string.permission_consequence_notifications),
    LOCATION("location", R.string.permission_consequence_location),
    BACKGROUND_LOCATION("background_location", R.string.permission_consequence_background_location),
    BATTERY("battery", R.string.permission_consequence_battery),
    VPN("vpn", R.string.permission_consequence_vpn)
}

/** How a permission is obtained: a Settings screen, a runtime permission dialog or the VPN consent dialog. */
enum class PermissionKind {
    SETTINGS,
    RUNTIME,
    VPN_CONSENT
}

/** Status of one permission for the onboarding list. `title` and `description` are string resources. */
data class PermissionStatus(
    val id: PermissionId,
    @StringRes val title: Int,
    @StringRes val description: Int,
    val granted: Boolean,
    val required: Boolean = id.required,
    val kind: PermissionKind,
    val runtimePermissions: List<String> = emptyList()
)

data class PermissionHealth(
    val missingRequired: Boolean = false,
    val missingVpnConsent: Boolean = false,
    val missingAccessibilityConsent: Boolean = false
) {
    val needsRepair: Boolean get() = missingRequired || missingVpnConsent || missingAccessibilityConsent

    companion object {
        fun from(permissions: List<PermissionStatus>, accessibilityEnabled: Boolean = false): PermissionHealth = PermissionHealth(
            missingRequired = permissions.any { it.required && !it.granted },
            missingVpnConsent = permissions.any { it.id == PermissionId.VPN && !it.granted },
            missingAccessibilityConsent = accessibilityEnabled && permissions.any { it.id == PermissionId.ACCESSIBILITY && !it.granted }
        )
    }
}

/** Checks the special permissions the app depends on and builds the intents that lead to the right Settings screens. */
class PermissionChecker(private val context: Context) {

    private val adminComponent = ComponentName(context, SaidatelaDeviceAdminReceiver::class.java)
    private val accessibilityComponent = ComponentName(context, AppAccessibilityService::class.java)
    internal val accessibilityDisclosure = context.getSharedPreferences("accessibility_disclosure", Context.MODE_PRIVATE)
    var accessibilityConsent: Boolean
        get() = accessibilityDisclosure.getBoolean("agreed", false)
        set(agreed) = accessibilityDisclosure.edit { putBoolean("agreed", agreed) }

    fun needsDnsVpn(config: NextDnsConfig?): Boolean {
        val code = NextDns.enabledCode(config) ?: return false
        return !NextDns.matchesActiveOrConfigured(context, code)
    }

    /** All permissions with their current status, including VPN consent when the DNS tunnel is needed. */
    fun all(needsDnsVpn: Boolean): List<PermissionStatus> = all(needsDnsVpn, isAccessibilityEnabled())

    private fun all(needsDnsVpn: Boolean, accessibilityEnabled: Boolean): List<PermissionStatus> {
        val list = mutableListOf(
            PermissionStatus(PermissionId.USAGE_ACCESS, R.string.permission_usage_title, R.string.permission_usage_text, isUsageAccessGranted(), kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.ACCESSIBILITY, R.string.permission_accessibility_title, R.string.permission_accessibility_text, accessibilityEnabled && accessibilityConsent, kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.OVERLAY, R.string.permission_overlay_title, R.string.permission_overlay_text, canDrawOverlays(), kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.DEVICE_ADMIN, R.string.permission_device_admin_title, R.string.permission_device_admin_text, isDeviceAdminActive(), kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.NOTIFICATIONS, R.string.permission_notifications_title, R.string.permission_notifications_text, areNotificationsEnabled(), kind = if (Build.VERSION.SDK_INT >= 33) PermissionKind.RUNTIME else PermissionKind.SETTINGS, runtimePermissions = if (Build.VERSION.SDK_INT >= 33) listOf(Manifest.permission.POST_NOTIFICATIONS) else emptyList()),
            PermissionStatus(PermissionId.LOCATION, R.string.permission_location_title, R.string.permission_location_text, hasFineLocation(), kind = PermissionKind.RUNTIME, runtimePermissions = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)),
            PermissionStatus(PermissionId.BACKGROUND_LOCATION, R.string.permission_background_location_title, R.string.permission_background_location_text, hasBackgroundLocation(), kind = PermissionKind.RUNTIME, runtimePermissions = if (Build.VERSION.SDK_INT >= 29) listOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)),
            PermissionStatus(PermissionId.BATTERY, R.string.permission_battery_title, R.string.permission_battery_text, isIgnoringBatteryOptimizations(), kind = PermissionKind.SETTINGS)
        )
        if (needsDnsVpn) {
            list.add(PermissionStatus(PermissionId.VPN, R.string.permission_vpn_title, R.string.permission_vpn_text, isVpnPrepared(), kind = PermissionKind.VPN_CONSENT))
        }
        return list
    }

    fun health(nextDns: NextDnsConfig?): PermissionHealth {
        val accessibilityEnabled = isAccessibilityEnabled()
        return PermissionHealth.from(all(needsDnsVpn(nextDns), accessibilityEnabled), accessibilityEnabled)
    }

    fun missingPermissions(nextDns: NextDnsConfig?): List<String> = all(needsDnsVpn(nextDns)).filter { !it.granted }.map { it.id.wireId }

    /** True when the "usage access" special permission is granted. */
    fun isUsageAccessGranted(): Boolean {
        val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        val mode = if (Build.VERSION.SDK_INT >= 29) {
            appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), context.packageName)
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), context.packageName)
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    /** True when the Saidatela accessibility service is enabled. */
    fun isAccessibilityEnabled(): Boolean {
        val enabled = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        val flat = accessibilityComponent.flattenToString()
        val short = accessibilityComponent.flattenToShortString()
        return enabled.split(':').any { it.equals(flat, ignoreCase = true) || it.equals(short, ignoreCase = true) }
    }

    /** True when the app may draw over other apps. */
    fun canDrawOverlays(): Boolean = Settings.canDrawOverlays(context)

    /** True when the device admin receiver is active. */
    fun isDeviceAdminActive(): Boolean {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        return dpm.isAdminActive(adminComponent)
    }

    /** True when notifications can be posted. */
    fun areNotificationsEnabled(): Boolean = NotificationManagerCompat.from(context).areNotificationsEnabled()

    /** True when fine location is granted. */
    fun hasFineLocation(): Boolean = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    /** True when background location is granted (always true before Android 10). */
    fun hasBackgroundLocation(): Boolean = if (Build.VERSION.SDK_INT >= 29) {
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
    } else {
        hasFineLocation()
    }

    /** True when the app is excluded from battery optimizations. */
    fun isIgnoringBatteryOptimizations(): Boolean {
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        return power.isIgnoringBatteryOptimizations(context.packageName)
    }

    /** True when the user already consented to the VPN (VpnService.prepare returns null). */
    fun isVpnPrepared(): Boolean = VpnService.prepare(context) == null

    /** Intent for the VPN consent dialog, null when consent was already given. */
    fun vpnConsentIntent(): Intent? = VpnService.prepare(context)

    /** Settings intent that lets the user grant the given permission. */
    fun settingsIntent(id: PermissionId): Intent {
        val packageUri = Uri.parse("package:${context.packageName}")
        return when (id) {
            PermissionId.USAGE_ACCESS -> Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, packageUri)
                .takeIf { it.resolveActivity(context.packageManager) != null }
                ?: Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
            PermissionId.ACCESSIBILITY -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            PermissionId.OVERLAY -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, packageUri)
            PermissionId.DEVICE_ADMIN -> Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
                .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, adminComponent)
                .putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION, context.getString(R.string.device_admin_explanation))
            PermissionId.NOTIFICATIONS -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            PermissionId.LOCATION, PermissionId.BACKGROUND_LOCATION -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri)
            PermissionId.BATTERY -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, packageUri)
            PermissionId.VPN -> vpnConsentIntent() ?: Intent(Settings.ACTION_VPN_SETTINGS)
        }
    }
}
