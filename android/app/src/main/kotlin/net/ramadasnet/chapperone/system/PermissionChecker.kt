package net.ramadasnet.chapperone.system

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
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import net.ramadasnet.chapperone.service.AppAccessibilityService
import net.ramadasnet.chapperone.service.ChapperoneDeviceAdminReceiver

/** Identifier of every permission / special access the app needs. */
enum class PermissionId {
    USAGE_ACCESS,
    ACCESSIBILITY,
    OVERLAY,
    DEVICE_ADMIN,
    NOTIFICATIONS,
    LOCATION,
    BACKGROUND_LOCATION,
    BATTERY,
    VPN
}

/** How a permission is obtained: a Settings screen, a runtime permission dialog or the VPN consent dialog. */
enum class PermissionKind {
    SETTINGS,
    RUNTIME,
    VPN_CONSENT
}

/** Status of one permission for the onboarding list. */
data class PermissionStatus(
    val id: PermissionId,
    val title: String,
    val description: String,
    val granted: Boolean,
    val required: Boolean,
    val kind: PermissionKind,
    val runtimePermissions: List<String> = emptyList()
)

/** Checks the special permissions the app depends on and builds the intents that lead to the right Settings screens. */
class PermissionChecker(private val context: Context) {

    private val adminComponent = ComponentName(context, ChapperoneDeviceAdminReceiver::class.java)
    private val accessibilityComponent = ComponentName(context, AppAccessibilityService::class.java)

    /** All permissions with their current status. VPN consent is only listed when NextDNS is enabled. */
    fun all(nextDnsEnabled: Boolean): List<PermissionStatus> {
        val list = mutableListOf(
            PermissionStatus(PermissionId.USAGE_ACCESS, "Usage access", "Lets Chapperone see which app is being used to count screen time.", isUsageAccessGranted(), required = true, kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.ACCESSIBILITY, "Accessibility service", "Lets Chapperone close blocked apps immediately and show the blocked screen.", isAccessibilityEnabled(), required = true, kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.OVERLAY, "Display over other apps", "Needed to show the blocked screen on top of other apps.", canDrawOverlays(), required = true, kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.DEVICE_ADMIN, "Device admin", "Makes it harder for the child to uninstall or deactivate Chapperone.", isDeviceAdminActive(), required = true, kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.NOTIFICATIONS, "Notifications", "Reminders about remaining time, lock times and extra time.", areNotificationsEnabled(), required = false, kind = if (Build.VERSION.SDK_INT >= 33) PermissionKind.RUNTIME else PermissionKind.SETTINGS, runtimePermissions = if (Build.VERSION.SDK_INT >= 33) listOf(Manifest.permission.POST_NOTIFICATIONS) else emptyList()),
            PermissionStatus(PermissionId.LOCATION, "Location", "Allows parents to see where the device is when they ask for it.", hasFineLocation(), required = false, kind = PermissionKind.RUNTIME, runtimePermissions = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)),
            PermissionStatus(PermissionId.BACKGROUND_LOCATION, "Background location", "Lets location requests work while the app is not open. Choose \"Allow all the time\".", hasBackgroundLocation(), required = false, kind = if (Build.VERSION.SDK_INT >= 29) PermissionKind.RUNTIME else PermissionKind.SETTINGS, runtimePermissions = if (Build.VERSION.SDK_INT >= 29) listOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else emptyList()),
            PermissionStatus(PermissionId.BATTERY, "Ignore battery optimizations", "Keeps the protection running reliably in the background.", isIgnoringBatteryOptimizations(), required = false, kind = PermissionKind.SETTINGS)
        )
        if (nextDnsEnabled) {
            list.add(PermissionStatus(PermissionId.VPN, "DNS filtering (VPN)", "Routes DNS requests through NextDNS as configured by the parents. Only DNS traffic is handled.", isVpnPrepared(), required = true, kind = PermissionKind.VPN_CONSENT))
        }
        return list
    }

    /** Required permissions that are currently missing. */
    fun missingRequired(nextDnsEnabled: Boolean): List<PermissionStatus> = all(nextDnsEnabled).filter { it.required && !it.granted }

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

    /** True when the Chapperone accessibility service is enabled. */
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
        val intent = when (id) {
            PermissionId.USAGE_ACCESS -> Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
            PermissionId.ACCESSIBILITY -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            PermissionId.OVERLAY -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, packageUri)
            PermissionId.DEVICE_ADMIN -> Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
                .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, adminComponent)
                .putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION, "Chapperone needs device admin rights so the child cannot remove the parental controls.")
            PermissionId.NOTIFICATIONS -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            PermissionId.LOCATION, PermissionId.BACKGROUND_LOCATION -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri)
            PermissionId.BATTERY -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, packageUri)
            PermissionId.VPN -> vpnConsentIntent() ?: Intent(Settings.ACTION_VPN_SETTINGS)
        }
        return intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}
