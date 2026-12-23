package com.saidatela.app.service

import android.os.Build
import android.view.accessibility.AccessibilityNodeInfo
import com.saidatela.app.domain.PolicyInput
import com.saidatela.app.system.PermissionId

/**
 * Detects the Settings (and app store) screens that could disable Saidatela: device admin deactivation, the app
 * info page (force stop / uninstall) and the accessibility service toggle. Detection is heuristic: a protected
 * screen is one belonging to a system package whose visible text mentions Saidatela together with a dangerous
 * action, or whose activity class is the device admin dialog.
 */
class SettingsGuard(
    private val appLabel: String,
    private val accessibilityLabel: String
) {
    private val accessibilityStopPrefixes: List<String> = setOf(appLabel.lowercase(), accessibilityLabel.lowercase()).flatMap { target ->
        listOf(
            "stop $target",
            "turn off $target",
            "disable $target",
            "$target beenden",
            "$target deaktivieren",
            "$target ausschalten",
            "$target stoppen",
            "parar $target",
            "desativar $target"
        )
    }

    private data class PermissionRequest(val id: PermissionId, val entered: Boolean = false)

    @Volatile
    private var permissionRequest: PermissionRequest? = null

    val requestedPermission: PermissionId?
        get() = permissionRequest?.id

    @Synchronized
    fun startPermissionRequest(id: PermissionId) {
        permissionRequest = PermissionRequest(id, entered = false)
    }

    @Synchronized
    fun finishPermissionRequest() {
        permissionRequest = null
    }

    /**
     * Tracks foreground transitions while a permission request is active:
     * - Entering the permission-flow package marks the flow as started.
     * - Returning to `ownPackage` after entering the flow ends the request.
     * - Switching to any other package (Home, Recents, another app) ends the request immediately.
     * - Transient system windows (`transient`: notification shade, volume dialog, heads-up, keyboard) overlay the
     *   flow without leaving it, so they keep the request. Screen off and lock end it in the monitor service.
     */
    @Synchronized
    fun onForeground(packageName: String, ownPackage: String, transient: Boolean = false) {
        val current = permissionRequest ?: return
        if (isPermissionFlowPackage(current.id, packageName)) {
            if (!current.entered) permissionRequest = current.copy(entered = true)
            return
        }
        if (transient) return
        if (packageName == ownPackage && !current.entered) return
        permissionRequest = null
    }

    /** True for packages whose screens are inspected. */
    fun isGuardedPackage(packageName: String?): Boolean = packageName != null && (PolicyInput.DEFAULT_SETTINGS_PACKAGES.contains(packageName) || PolicyInput.DEFAULT_STORE_PACKAGES.contains(packageName) || GUARDED_EXTRA.contains(packageName))

    /** Decides whether the current window (class name + visible text) is a protected screen. */
    fun isProtectedScreen(
        packageName: String,
        className: CharSequence?,
        root: AccessibilityNodeInfo?,
        onboarding: Boolean,
        settingsBlocked: Boolean,
        adminActive: Boolean,
        protectPrivateDns: Boolean
    ): Boolean {
        if (root?.packageName?.toString() != packageName) return false
        val texts = mutableListOf<String>()
        val privateDnsControl = collectText(root, texts, 0, protectPrivateDns)
        return isProtectedScreen(packageName, className?.toString().orEmpty(), texts, root.window?.title?.toString().orEmpty(), onboarding, settingsBlocked, adminActive, protectPrivateDns, privateDnsControl)
    }

    internal fun isProtectedScreen(
        packageName: String,
        className: String,
        texts: List<String>,
        windowTitle: String = "",
        onboarding: Boolean = false,
        settingsBlocked: Boolean = false,
        adminActive: Boolean = false,
        protectPrivateDns: Boolean = false,
        privateDnsControl: Boolean = false
    ): Boolean {
        val cls = className.lowercase()
        val title = windowTitle.trim().lowercase()
        val labels = (texts + windowTitle).map { it.trim().lowercase() }.filter { it.isNotEmpty() }
        val joined = labels.joinToString("\n")
        val serviceLabel = accessibilityLabel.lowercase()
        val mentionsApp = joined.contains(appLabel.lowercase()) || joined.contains(serviceLabel)
        val settings = packageName in PolicyInput.DEFAULT_SETTINGS_PACKAGES
        val permission = requestedPermission.takeIf { settings }
        if (settings && !onboarding && protectPrivateDns && (privateDnsControl || cls.contains("privatedns"))) return true

        if (settings && (onboarding || permission != null)) {
            if (SENSITIVE_SETTINGS_CLASSES.any(cls::contains) || title in SENSITIVE_SETTINGS_TITLES) return true
        }
        if (settings && mentionsApp) {
            if (cls.contains("installedappdetails") || cls.contains("appinfodashboard") || title in APP_INFO_TITLES) return true
            if (labels.any { it in APP_REMOVAL_ACTIONS }) return true
        }
        if (packageName in GUARDED_EXTRA && mentionsApp && cls.contains("uninstall")) return true

        if (DEVICE_ADMIN_CLASSES.any(cls::contains) && mentionsApp) {
            return permission != PermissionId.DEVICE_ADMIN || !cls.endsWith("deviceadminadd") || adminActive
        }

        val expected = when (permission) {
            PermissionId.ACCESSIBILITY -> {
                if (mentionsApp && labels.any { it in ACCESSIBILITY_STOP_ACTIONS || accessibilityStopPrefixes.any(it::startsWith) }) return true
                cls.endsWith("accessibilitysettingsactivity") || title in ACCESSIBILITY_TITLES ||
                    labels.any { it == serviceLabel || it == "use $serviceLabel" || it == "usar $serviceLabel" || it == "$serviceLabel verwenden" }
            }
            PermissionId.USAGE_ACCESS -> {
                if (cls.endsWith("appusageaccesssettingsactivity") || labels.any { it in USAGE_SWITCH_LABELS }) mentionsApp
                else cls.contains("usageaccess") || labels.any { it in USAGE_TITLES }
            }
            PermissionId.OVERLAY -> {
                if (labels.any { it in OVERLAY_SWITCH_LABELS }) mentionsApp
                else cls.contains("overlay") || labels.any { it in OVERLAY_TITLES }
            }
            PermissionId.DEVICE_ADMIN -> cls.endsWith("deviceadminadd") && !adminActive
            PermissionId.NOTIFICATIONS -> mentionsApp && (cls.contains("appnotification") || labels.any { it in NOTIFICATION_TITLES })
            PermissionId.BATTERY -> cls.contains("requestignorebatteryoptimizations") || labels.any { it in BATTERY_TITLES }
            PermissionId.LOCATION, PermissionId.BACKGROUND_LOCATION ->
                mentionsApp && (cls.contains("apppermission") || cls.contains("locationpermission") || labels.any { it in LOCATION_TITLES })
            else -> false
        }
        if (expected) return false
        if (permission != null && settingsBlocked && labels.isNotEmpty()) return true

        return mentionsApp && DANGEROUS_WORDS.any(joined::contains)
    }

    /** Depth-first collection of node texts and content descriptions, bounded to keep the cost low. */
    private fun collectText(node: AccessibilityNodeInfo?, out: MutableList<String>, depth: Int, lookForPrivateDns: Boolean): Boolean {
        if (node == null || depth > MAX_DEPTH || out.size > MAX_NODES) return false
        var privateDnsControl = lookForPrivateDns && node.viewIdResourceName?.substringAfter(":id/") in PRIVATE_DNS_CONTROLS
        node.text?.toString()?.takeIf { it.isNotBlank() }?.let { out.add(it) }
        node.contentDescription?.toString()?.takeIf { it.isNotBlank() }?.let { out.add(it) }
        for (index in 0 until node.childCount) {
            val child = try {
                node.getChild(index)
            } catch (error: Exception) {
                null
            } ?: continue
            try {
                privateDnsControl = collectText(child, out, depth + 1, lookForPrivateDns) || privateDnsControl
            } finally {
                if (Build.VERSION.SDK_INT < 34) {
                    @Suppress("DEPRECATION")
                    child.recycle()
                }
            }
        }
        return privateDnsControl
    }

    companion object {
        private const val MAX_DEPTH = 24
        private const val MAX_NODES = 300

        private val PRIVATE_DNS_CONTROLS = setOf("private_dns_mode_provider", "private_dns_mode_provider_hostname")

        private val PERMISSION_CONTROLLER_PACKAGES = setOf(
            "com.android.permissioncontroller",
            "com.google.android.permissioncontroller"
        )
        private val GUARDED_EXTRA = setOf(
            "com.google.android.packageinstaller",
            "com.android.packageinstaller",
            "com.samsung.android.packageinstaller",
            "com.miui.packageinstaller",
            "com.oplus.appdetail",
            "com.coloros.appdetail"
        )
        private val DEVICE_ADMIN_CLASSES = listOf("deviceadminadd", "deviceadminsettings", "deviceadmindetails")

        /** True when `packageName` hosts the system flow for `permission`. */
        fun isPermissionFlowPackage(permission: PermissionId?, packageName: String): Boolean = when (permission) {
            null -> false
            PermissionId.BACKGROUND_LOCATION -> packageName in PolicyInput.DEFAULT_SETTINGS_PACKAGES || packageName in PERMISSION_CONTROLLER_PACKAGES
            else -> packageName in PolicyInput.DEFAULT_SETTINGS_PACKAGES
        }

        /**
         * True when `className` looks like an Activity (not a View/Widget) belonging to `packageName` or one of the
         * guarded Settings / package-installer packages (e.g. GMS, Samsung and MIUI package installers hosting
         * AOSP's `com.android.packageinstaller.UninstallerActivity`).
         */
        fun isGuardedActivityClass(packageName: String, className: String): Boolean =
            className.isNotEmpty() && (
                className.startsWith("$packageName.") ||
                    PolicyInput.DEFAULT_SETTINGS_PACKAGES.any { className.startsWith("$it.") } ||
                    GUARDED_EXTRA.any { className.startsWith("$it.") }
                )
        private val SENSITIVE_SETTINGS_CLASSES = listOf("developmentsettings", "developeroptions", "datetimesettings", "masterclear", "factoryreset", "resetoptions", "resetdashboard", "usersettings", "vpnsettings")
        private val SENSITIVE_SETTINGS_TITLES = setOf(
            "developer options", "date & time", "reset options", "erase all data (factory reset)", "users", "vpn",
            "entwickleroptionen", "datum & uhrzeit", "optionen zum zurücksetzen", "nutzer",
            "opções do desenvolvedor", "data e hora", "opções de redefinição", "usuários"
        )
        private val APP_INFO_TITLES = setOf("app info", "app-info", "informações do app")
        private val APP_REMOVAL_ACTIONS = setOf("force stop", "uninstall", "clear storage", "clear data", "stopp erzwingen", "deinstallieren", "speicherinhalt löschen", "forçar parada", "desinstalar", "limpar dados")
        private val ACCESSIBILITY_STOP_ACTIONS = setOf("stop", "turn off", "disable", "beenden", "stopp", "stoppen", "ausschalten", "deaktivieren", "parar", "desativar")
        private val ACCESSIBILITY_TITLES = setOf("accessibility", "barrierefreiheit", "acessibilidade")
        private val USAGE_TITLES = setOf("usage access", "nutzungszugriff", "apps mit nutzungsdatenzugriff", "acesso ao uso")
        private val USAGE_SWITCH_LABELS = setOf("permit usage access", "nutzungszugriff erlauben", "zugriff auf nutzungsdaten gewähren", "permitir acesso ao uso")
        private val OVERLAY_TITLES = setOf("display over other apps", "appear on top", "über anderen apps einblenden", "sobrepor a outros apps")
        private val OVERLAY_SWITCH_LABELS = setOf("allow display over other apps", "einblenden über anderen apps erlauben", "permitir sobreposição a outros apps")
        private val NOTIFICATION_TITLES = setOf("notifications", "app notifications", "benachrichtigungen", "app-benachrichtigungen", "notificações", "notificações do app")
        private val BATTERY_TITLES = setOf("let app always run in background?", "allow app to always run in background?", "app immer im hintergrund ausführen lassen?", "permitir que o app sempre seja executado em segundo plano?")
        private val LOCATION_TITLES = setOf("location access for this app", "location permission", "standortberechtigung", "permissão de localização")
        private val DANGEROUS_WORDS = listOf(
            "uninstall",
            "force stop",
            "force close",
            "deactivate",
            "turn off",
            "disable",
            "remove",
            "clear storage",
            "clear data",
            "stop",
            "use ", // "Use Saidatela protection" accessibility toggle
            // Settings follow the system language: German and Brazilian Portuguese equivalents.
            "deinstallieren",
            "deaktivieren",
            "ausschalten",
            "entfernen",
            "speicher leeren",
            "daten löschen",
            "beenden",
            "verwenden",
            "desinstalar",
            "forçar parada",
            "forçar interrupção",
            "desativar",
            "limpar armazenamento",
            "limpar dados",
            "parar",
            "usar "
        )
    }
}
