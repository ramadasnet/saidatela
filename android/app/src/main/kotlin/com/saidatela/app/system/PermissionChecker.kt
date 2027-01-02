package com.saidatela.app.system

import android.Manifest
import android.app.AppOpsManager
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.annotation.StringRes
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import com.saidatela.app.R
import com.saidatela.app.service.AppAccessibilityService
import com.saidatela.app.service.SaidatelaDeviceAdminReceiver

/** Identifier of every permission / special access the app needs. */
enum class PermissionId(val wireId: String, @StringRes val consequence: Int, val required: Boolean = false) {
    USAGE_ACCESS("usage_access", R.string.permission_consequence_usage, required = true),
    ACCESSIBILITY("accessibility", R.string.permission_consequence_accessibility),
    OVERLAY("overlay", R.string.permission_consequence_overlay, required = true),
    DEVICE_ADMIN("device_admin", R.string.permission_consequence_device_admin, required = true),
    NOTIFICATIONS("notifications", R.string.permission_consequence_notifications),
    LOCATION("location", R.string.permission_consequence_location),
    BACKGROUND_LOCATION("background_location", R.string.permission_consequence_background_location),
    BATTERY("battery", R.string.permission_consequence_battery)
}

/** How a permission is obtained: a Settings screen or a runtime permission dialog. */
enum class PermissionKind {
    SETTINGS,
    RUNTIME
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

/**
 * Consent to the accessibility disclosure. `MISSING` covers "never accepted" and "accepted an older version": the
 * child-facing repair flow may ask again. `REVOKED` means a guardian withdrew consent in the Guardian area: only the
 * Guardian area may grant it again.
 */
enum class AccessibilityConsent {
    ACCEPTED,
    MISSING,
    REVOKED
}

/**
 * `missingAccessibilityConsent` is a gap the child-facing repair flow may fix. `accessibilityRevoked` (a guardian
 * withdrew consent) is not a repair gap: it never asks for repair.
 */
data class PermissionHealth(
    val missingRequired: Boolean = false,
    val missingAccessibilityConsent: Boolean = false,
    val accessibilityRevoked: Boolean = false
) {
    val needsRepair: Boolean get() = missingRequired || missingAccessibilityConsent

    companion object {
        fun from(
            permissions: List<PermissionStatus>,
            accessibilityEnabled: Boolean = false,
            accessibilityConsent: AccessibilityConsent = AccessibilityConsent.MISSING
        ): PermissionHealth {
            val revoked = accessibilityConsent == AccessibilityConsent.REVOKED
            return PermissionHealth(
                missingRequired = permissions.any { it.required && !it.granted },
                missingAccessibilityConsent = accessibilityEnabled && !revoked && permissions.any { it.id == PermissionId.ACCESSIBILITY && !it.granted },
                accessibilityRevoked = revoked
            )
        }
    }
}

/** Checks the special permissions the app depends on and builds the intents that lead to the right Settings screens. */
class PermissionChecker(private val context: Context) {

    private val adminComponent = ComponentName(context, SaidatelaDeviceAdminReceiver::class.java)
    private val accessibilityComponent = ComponentName(context, AppAccessibilityService::class.java)
    internal val accessibilityDisclosure = context.getSharedPreferences("accessibility_disclosure", Context.MODE_PRIVATE)
    val accessibilityConsentState: AccessibilityConsent get() = readAccessibilityConsent(accessibilityDisclosure)

    /** True only when the current disclosure is accepted and no guardian revoked it. */
    val accessibilityConsent: Boolean get() = accessibilityConsentState == AccessibilityConsent.ACCEPTED

    /**
     * Records the answer to the disclosure. After a guardian revoked consent, only the Guardian area (`byGuardian`)
     * can change it: other callers are ignored. Returns true when consent is now accepted.
     */
    fun respondToAccessibilityDisclosure(agreed: Boolean, byGuardian: Boolean): Boolean {
        val next = accessibilityConsentAfterResponse(accessibilityConsentState, agreed, byGuardian)
        writeAccessibilityConsent(next)
        return next == AccessibilityConsent.ACCEPTED
    }

    /** Withdraws consent from the Guardian area. Only the Guardian area can grant it again. */
    fun revokeAccessibilityConsent() = writeAccessibilityConsent(AccessibilityConsent.REVOKED)

    /**
     * Forgets every answer to the disclosure (unlink). Consent is then missing, not revoked: the accessibility service
     * stops monitoring and the next onboarding asks for consent again.
     */
    fun resetAccessibilityConsent() = resetAccessibilityConsent(accessibilityDisclosure)

    private fun writeAccessibilityConsent(state: AccessibilityConsent) = accessibilityDisclosure.edit {
        remove(LEGACY_AGREED_KEY)
        if (state == AccessibilityConsent.ACCEPTED) putInt(ACCEPTED_VERSION_KEY, ACCESSIBILITY_DISCLOSURE_VERSION) else remove(ACCEPTED_VERSION_KEY)
        if (state == AccessibilityConsent.REVOKED) putBoolean(REVOKED_BY_GUARDIAN_KEY, true) else remove(REVOKED_BY_GUARDIAN_KEY)
    }

    /** All permissions with their current status. */
    fun all(): List<PermissionStatus> = all(isAccessibilityEnabled())

    private fun all(accessibilityEnabled: Boolean): List<PermissionStatus> =
        listOf(
            PermissionStatus(PermissionId.USAGE_ACCESS, R.string.permission_usage_title, R.string.permission_usage_text, isUsageAccessGranted(), kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.ACCESSIBILITY, R.string.permission_accessibility_title, R.string.permission_accessibility_text, accessibilityEnabled && accessibilityConsent, kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.OVERLAY, R.string.permission_overlay_title, R.string.permission_overlay_text, canDrawOverlays(), kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.DEVICE_ADMIN, R.string.permission_device_admin_title, R.string.permission_device_admin_text, isDeviceAdminActive(), required = isDeviceAdminSupported(), kind = PermissionKind.SETTINGS),
            PermissionStatus(PermissionId.NOTIFICATIONS, R.string.permission_notifications_title, R.string.permission_notifications_text, areNotificationsEnabled(), kind = if (Build.VERSION.SDK_INT >= 33) PermissionKind.RUNTIME else PermissionKind.SETTINGS, runtimePermissions = if (Build.VERSION.SDK_INT >= 33) listOf(Manifest.permission.POST_NOTIFICATIONS) else emptyList()),
            PermissionStatus(PermissionId.LOCATION, R.string.permission_location_title, R.string.permission_location_text, hasFineLocation(), kind = PermissionKind.RUNTIME, runtimePermissions = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)),
            PermissionStatus(PermissionId.BACKGROUND_LOCATION, R.string.permission_background_location_title, R.string.permission_background_location_text, hasBackgroundLocation(), kind = PermissionKind.RUNTIME, runtimePermissions = if (Build.VERSION.SDK_INT >= 29) listOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)),
            PermissionStatus(PermissionId.BATTERY, R.string.permission_battery_title, R.string.permission_battery_text, isIgnoringBatteryOptimizations(), kind = PermissionKind.SETTINGS)
        )

    fun health(): PermissionHealth {
        val accessibilityEnabled = isAccessibilityEnabled()
        return PermissionHealth.from(all(accessibilityEnabled), accessibilityEnabled, accessibilityConsentState)
    }

    fun missingPermissions(): List<String> = all().filter { !it.granted }.map { it.id.wireId }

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

    /** True when the device supports device administration (false on some low-RAM or Chromebook builds). */
    fun isDeviceAdminSupported(): Boolean = context.packageManager.hasSystemFeature(PackageManager.FEATURE_DEVICE_ADMIN)

    /** True when the device admin receiver is active. */
    fun isDeviceAdminActive(): Boolean {
        if (!isDeviceAdminSupported()) return false
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager ?: return false
        return dpm.isAdminActive(adminComponent)
    }

    /**
     * Deactivates the device admin receiver when active (used during unlinking so the app can be uninstalled).
     * Returns true only once `!dpm.isAdminActive` confirms deactivation: `removeActiveAdmin` is asynchronous on
     * Android, so a `false` return keeps the unlink retry marker set until `SaidatelaDeviceAdminReceiver.onDisabled`
     * or a later retry confirms removal.
     */
    fun removeDeviceAdmin(): Boolean {
        if (!isDeviceAdminSupported()) return true
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager ?: return false
        return deactivateDeviceAdmin(
            isActive = { dpm.isAdminActive(adminComponent) },
            removeActiveAdmin = { dpm.removeActiveAdmin(adminComponent) }
        )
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

    /** Settings intent that lets the user grant the given permission. */
    fun settingsIntent(id: PermissionId): Intent? {
        val packageUri = Uri.parse("package:${context.packageName}")
        return when (id) {
            PermissionId.USAGE_ACCESS -> Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, packageUri)
                .takeIf { it.resolveActivity(context.packageManager) != null }
                ?: Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
            PermissionId.ACCESSIBILITY -> if (accessibilityConsent) Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS) else null
            PermissionId.OVERLAY -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, packageUri)
            PermissionId.DEVICE_ADMIN -> Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
                .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, adminComponent)
                .putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION, context.getString(R.string.device_admin_explanation))
            PermissionId.NOTIFICATIONS -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            PermissionId.LOCATION, PermissionId.BACKGROUND_LOCATION -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri)
            PermissionId.BATTERY -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, packageUri)
        }
    }
}

/**
 * Deactivates the device admin when active and returns true only once `!isActive()` confirms deactivation.
 * `DevicePolicyManager.removeActiveAdmin` is asynchronous on Android, so returning false keeps retries pending.
 */
internal fun deactivateDeviceAdmin(isActive: () -> Boolean, removeActiveAdmin: () -> Unit): Boolean {
    if (isActive()) {
        removeActiveAdmin()
    }
    return !isActive()
}

private const val ACCESSIBILITY_DISCLOSURE_VERSION = 1
private const val ACCEPTED_VERSION_KEY = "accepted_version"
private const val REVOKED_BY_GUARDIAN_KEY = "revoked_by_guardian"
private const val LEGACY_AGREED_KEY = "agreed"

/** Removes every key of the `accessibility_disclosure` preferences, the legacy `agreed` key included. */
internal fun resetAccessibilityConsent(prefs: SharedPreferences) = prefs.edit {
    remove(ACCEPTED_VERSION_KEY)
    remove(REVOKED_BY_GUARDIAN_KEY)
    remove(LEGACY_AGREED_KEY)
}

internal fun readAccessibilityConsent(prefs: SharedPreferences): AccessibilityConsent =
    accessibilityConsentState(prefs.getInt(ACCEPTED_VERSION_KEY, 0), prefs.getBoolean(REVOKED_BY_GUARDIAN_KEY, false))

/** Outside the Guardian area, the accessibility card opens the disclosure (Review) unless a guardian revoked consent. */
internal fun canReviewAccessibilityDisclosure(consent: AccessibilityConsent, guardian: Boolean): Boolean =
    guardian || consent != AccessibilityConsent.REVOKED

internal fun hasCurrentAccessibilityConsent(acceptedVersion: Int): Boolean = acceptedVersion == ACCESSIBILITY_DISCLOSURE_VERSION

/** A guardian revocation wins over any stored version. */
internal fun accessibilityConsentState(acceptedVersion: Int, revokedByGuardian: Boolean): AccessibilityConsent = when {
    revokedByGuardian -> AccessibilityConsent.REVOKED
    hasCurrentAccessibilityConsent(acceptedVersion) -> AccessibilityConsent.ACCEPTED
    else -> AccessibilityConsent.MISSING
}

/**
 * Consent after an answer to the disclosure. Outside the Guardian area a guardian revocation cannot be changed; a
 * guardian who declines again keeps it revoked.
 */
internal fun accessibilityConsentAfterResponse(current: AccessibilityConsent, agreed: Boolean, byGuardian: Boolean): AccessibilityConsent = when {
    current == AccessibilityConsent.REVOKED && !byGuardian -> AccessibilityConsent.REVOKED
    agreed -> AccessibilityConsent.ACCEPTED
    current == AccessibilityConsent.REVOKED -> AccessibilityConsent.REVOKED
    else -> AccessibilityConsent.MISSING
}
