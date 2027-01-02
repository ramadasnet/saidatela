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
    private val accessibilityLabel: String,
    private val ownPackageName: String = ""
) {
    private val normalizedAppLabel: String = normalizeText(appLabel)
    private val normalizedServiceLabel: String = normalizeText(accessibilityLabel)
    private val normalizedPackageName: String = normalizeText(ownPackageName)
    private val targetNames: Set<String> = setOf(normalizedAppLabel, normalizedServiceLabel).filter { it.isNotEmpty() }.toSet()

    private val accessibilityToggleLabels: Set<String> = setOf(
        "use $normalizedServiceLabel",
        "usar $normalizedServiceLabel",
        "utiliser $normalizedServiceLabel",
        "$normalizedServiceLabel verwenden"
    )

    private val accessibilityStopPrefixes: List<String> = targetNames.flatMap { target ->
        listOf(
            "stop $target",
            "turn off $target",
            "disable $target",
            "$target beenden",
            "$target deaktivieren",
            "$target ausschalten",
            "$target stoppen",
            "parar $target",
            "desativar $target",
            "arrêter $target",
            "désactiver $target"
        )
    }

    private val appActionPrefixPhrases: List<String> = targetNames.flatMap { target ->
        listOf(
            "uninstall $target",
            "force stop $target",
            "force close $target",
            "deactivate $target",
            "turn off $target",
            "disable $target",
            "remove $target",
            "stop $target",
            "use $target",
            "desinstalar $target",
            "desinstalar o app $target",
            "desinstalar o aplicativo $target",
            "desativar $target",
            "parar $target",
            "usar $target",
            "désinstaller $target",
            "désinstaller l'appli $target",
            "désinstaller l'application $target",
            "désactiver $target",
            "arrêter $target",
            "supprimer $target",
            "utiliser $target",
            "forcer l'arrêt de $target"
        )
    }

    private val appActionSuffixPhrases: List<String> = targetNames.flatMap { target ->
        listOf(
            "$target deinstallieren",
            "$target deaktivieren",
            "$target ausschalten",
            "$target entfernen",
            "$target beenden",
            "$target stoppen",
            "$target verwenden"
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
        val title = normalizeText(windowTitle)
        val labels = (texts + windowTitle).map(::normalizeText).filter { it.isNotEmpty() }
        val joined = labels.joinToString("\n")
        val serviceLabel = normalizedServiceLabel
        val identifiesApp = labels.any(::isOwnAppLabel)
        val settings = packageName in PolicyInput.DEFAULT_SETTINGS_PACKAGES
        val permission = requestedPermission.takeIf { settings }
        if (settings && !onboarding && protectPrivateDns && (privateDnsControl || cls.contains("privatedns"))) return true

        if (settings && (onboarding || permission != null)) {
            if (SENSITIVE_SETTINGS_CLASSES.any(cls::contains) || title in SENSITIVE_SETTINGS_TITLES) return true
        }
        if (settings && identifiesApp) {
            if (cls.contains("installedappdetails") || cls.contains("appinfodashboard") || title in APP_INFO_TITLES) return true
            if (labels.any { it in APP_REMOVAL_ACTIONS }) return true
        }
        if (packageName in GUARDED_EXTRA && identifiesApp && cls.contains("uninstall")) return true

        if (DEVICE_ADMIN_CLASSES.any(cls::contains) && identifiesApp) {
            return permission != PermissionId.DEVICE_ADMIN || !cls.endsWith("deviceadminadd") || adminActive
        }

        val expected = when (permission) {
            PermissionId.ACCESSIBILITY -> {
                if (identifiesApp && labels.any { it in ACCESSIBILITY_STOP_ACTIONS || accessibilityStopPrefixes.any { prefix -> matchesExactPhrase(it, prefix) } }) return true
                cls.endsWith("accessibilitysettingsactivity") || title in ACCESSIBILITY_TITLES ||
                    labels.any { it == serviceLabel || it in accessibilityToggleLabels }
            }
            PermissionId.USAGE_ACCESS -> {
                if (cls.endsWith("appusageaccesssettingsactivity") || labels.any { it in USAGE_SWITCH_LABELS }) identifiesApp
                else cls.contains("usageaccess") || labels.any { it in USAGE_TITLES }
            }
            PermissionId.OVERLAY -> {
                if (labels.any { it in OVERLAY_SWITCH_LABELS }) identifiesApp
                else cls.contains("overlay") || labels.any { it in OVERLAY_TITLES }
            }
            PermissionId.DEVICE_ADMIN -> cls.endsWith("deviceadminadd") && !adminActive
            PermissionId.NOTIFICATIONS -> identifiesApp && (cls.contains("appnotification") || labels.any { it in NOTIFICATION_TITLES })
            PermissionId.BATTERY -> cls.contains("requestignorebatteryoptimizations") || labels.any { it in BATTERY_TITLES }
            PermissionId.LOCATION, PermissionId.BACKGROUND_LOCATION ->
                identifiesApp && (cls.contains("apppermission") || cls.contains("locationpermission") || labels.any { it in LOCATION_TITLES })
            else -> false
        }
        if (expected) return false
        if (permission != null && settingsBlocked && labels.isNotEmpty()) return true

        return identifiesApp && DANGEROUS_WORDS.any(joined::contains)
    }

    /**
     * True when a single visible label identifies Saidatela itself (exact app/service label, whole own package name,
     * or a known dialog/toggle phrase targeting Saidatela rather than another app like "Saidatela Notes").
     */
    private fun isOwnAppLabel(label: String): Boolean {
        if (label in targetNames) return true
        if (normalizedPackageName.isNotEmpty() && containsPackageToken(label, normalizedPackageName)) return true
        if (label in accessibilityToggleLabels) return true
        if (accessibilityStopPrefixes.any { matchesExactPhrase(label, it) }) return true
        val cleaned = stripQuotes(label)
        if (cleaned in targetNames) return true
        return appActionPrefixPhrases.any { matchesActionPrefixPhrase(cleaned, it) } ||
            appActionSuffixPhrases.any { matchesActionSuffixPhrase(cleaned, it) }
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

        private val WHITESPACE_RUN = Regex("[\\s\\u00A0\\u202F]+")

        private fun normalizeText(text: String): String =
            text.trim().lowercase().replace('\u2019', '\'')

        /**
         * Strips surrounding quote delimiters while preserving apostrophes inside words (e.g. French `l'arrêt`).
         * Also collapses whitespace left behind by spaced quotes such as French guillemets (`« Saidatela »`).
         */
        private fun stripQuotes(text: String): String {
            val out = StringBuilder(text.length)
            for (index in text.indices) {
                val c = text[index]
                val isInternalApostrophe = (c == '\'' || c == '\u2019') &&
                    index > 0 && index + 1 < text.length &&
                    text[index - 1].isLetter() && text[index + 1].isLetter()
                when {
                    isInternalApostrophe -> out.append('\'')
                    c == '"' || c == '\'' || c == '«' || c == '»' || c == '“' || c == '”' || c == '„' || c == '‘' || c == '’' || c == '‚' -> Unit
                    else -> out.append(c)
                }
            }
            return out.toString().replace(WHITESPACE_RUN, " ").trim()
        }

        /** True when `label` equals `phrase` followed only by optional punctuation or whitespace (no extra words). */
        private fun matchesExactPhrase(label: String, phrase: String): Boolean {
            if (!label.startsWith(phrase)) return false
            return label.substring(phrase.length).none { it.isLetterOrDigit() }
        }

        /**
         * True when `phrase` (ending in the app/service name) appears at a word boundary and nothing after it has
         * letters or digits, so "Uninstall Saidatela?" matches while "Uninstall Saidatela Notes?" does not.
         */
        private fun matchesActionPrefixPhrase(label: String, phrase: String): Boolean {
            var start = label.indexOf(phrase)
            while (start >= 0) {
                val leftOk = start == 0 || !label[start - 1].isLetterOrDigit()
                val tail = label.substring(start + phrase.length)
                if (leftOk && tail.none { it.isLetterOrDigit() }) return true
                start = label.indexOf(phrase, start + 1)
            }
            return false
        }

        /**
         * True when `phrase` (app/service name followed by verb, e.g. German) appears on word boundaries and any
         * preceding text is a known German dialog prompt prefix rather than extra words of another app's name
         * (so "Möchtest du My Saidatela deinstallieren?" does not match).
         */
        private fun matchesActionSuffixPhrase(label: String, phrase: String): Boolean {
            var start = label.indexOf(phrase)
            while (start >= 0) {
                val end = start + phrase.length
                val leftOk = start == 0 || !label[start - 1].isLetterOrDigit()
                val rightOk = end == label.length || !label[end].isLetterOrDigit()
                if (leftOk && rightOk) {
                    val head = label.substring(0, start).trim { !it.isLetterOrDigit() }
                    if (head.isEmpty() || head in GERMAN_ACTION_PREFIXES) return true
                }
                start = label.indexOf(phrase, start + 1)
            }
            return false
        }

        private val GERMAN_ACTION_PREFIXES = setOf(
            "app",
            "die app",
            "diese app",
            "dienst",
            "den dienst",
            "möchtest du",
            "möchtest du wirklich",
            "möchtest du die app",
            "möchtest du diese app",
            "möchtest du den dienst",
            "möchten sie",
            "möchten sie wirklich",
            "möchten sie die app",
            "möchten sie diese app",
            "möchten sie den dienst",
            "willst du",
            "willst du wirklich",
            "willst du die app",
            "willst du diese app",
            "willst du den dienst"
        )

        /** True when `pkg` appears as a full package identifier token (not a prefix of another package name). */
        private fun containsPackageToken(label: String, pkg: String): Boolean {
            var start = label.indexOf(pkg)
            while (start >= 0) {
                val end = start + pkg.length
                val leftOk = start == 0 || !isPackageChar(label[start - 1])
                val rightOk = end == label.length || !isPackageChar(label[end])
                if (leftOk && rightOk) return true
                start = label.indexOf(pkg, start + 1)
            }
            return false
        }

        private fun isPackageChar(c: Char): Boolean = c.isLetterOrDigit() || c == '.' || c == '_'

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
        private val APP_INFO_TITLES = setOf("app info", "app-info", "informações do app", "informations sur l'appli", "infos sur l'appli")
        private val APP_REMOVAL_ACTIONS = setOf(
            "force stop", "uninstall", "clear storage", "clear data",
            "stopp erzwingen", "deinstallieren", "speicherinhalt löschen",
            "forçar parada", "desinstalar", "limpar dados",
            "forcer l'arrêt", "désinstaller", "désactiver", "effacer l'espace de stockage", "effacer le stockage", "effacer les données"
        )
        private val ACCESSIBILITY_STOP_ACTIONS = setOf("stop", "turn off", "disable", "beenden", "stopp", "stoppen", "ausschalten", "deaktivieren", "parar", "desativar", "arrêter", "désactiver")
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
            "usar ",
            // French equivalents.
            "désinstaller",
            "forcer l'arrêt",
            "désactiver",
            "supprimer",
            "effacer l'espace de stockage",
            "effacer le stockage",
            "effacer les données",
            "arrêter",
            "utiliser "
        )
    }
}
