package net.ramadasnet.saidatela.service

import android.os.Build
import android.view.accessibility.AccessibilityNodeInfo
import net.ramadasnet.saidatela.domain.PolicyInput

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
    @Volatile
    private var graceUntilMillis: Long = 0L

    /**
     * Allows Settings screens about Saidatela for a while: used when the permissions screen opens them. While active,
     * the EnforcementController also lets the permission flow (Settings, VPN consent) through any block.
     */
    fun grantGrace(durationMillis: Long = DEFAULT_GRACE_MILLIS) {
        graceUntilMillis = System.currentTimeMillis() + durationMillis
    }

    /** Ends the grace period (back from Settings, onboarding finished). */
    fun revokeGrace() {
        graceUntilMillis = 0L
    }

    /** True while the grace period is active. */
    val inGrace: Boolean
        get() = System.currentTimeMillis() < graceUntilMillis

    /** True for packages whose screens are inspected. */
    fun isGuardedPackage(packageName: String?): Boolean = packageName != null && (PolicyInput.DEFAULT_SETTINGS_PACKAGES.contains(packageName) || PolicyInput.DEFAULT_STORE_PACKAGES.contains(packageName) || GUARDED_EXTRA.contains(packageName))

    /** Decides whether the current window (class name + visible text) is a protected screen. */
    fun isProtectedScreen(className: CharSequence?, root: AccessibilityNodeInfo?): Boolean {
        if (inGrace) return false
        val cls = className?.toString() ?: ""
        val texts = mutableListOf<String>()
        collectText(root, texts, 0)
        val joined = texts.joinToString("\n").lowercase()
        val mentionsApp = joined.contains(appLabel.lowercase()) || joined.contains(accessibilityLabel.lowercase())

        // Device admin deactivation dialog always mentions the admin app name.
        if (DEVICE_ADMIN_CLASSES.any { cls.contains(it, ignoreCase = true) } && mentionsApp) return true

        if (!mentionsApp) return false

        // App info / accessibility service / store listing with a dangerous action visible.
        return DANGEROUS_WORDS.any { joined.contains(it) }
    }

    /** Depth-first collection of node texts and content descriptions, bounded to keep the cost low. */
    private fun collectText(node: AccessibilityNodeInfo?, out: MutableList<String>, depth: Int) {
        if (node == null || depth > MAX_DEPTH || out.size > MAX_NODES) return
        node.text?.toString()?.takeIf { it.isNotBlank() }?.let { out.add(it) }
        node.contentDescription?.toString()?.takeIf { it.isNotBlank() }?.let { out.add(it) }
        for (index in 0 until node.childCount) {
            val child = try {
                node.getChild(index)
            } catch (error: Exception) {
                null
            } ?: continue
            try {
                collectText(child, out, depth + 1)
            } finally {
                if (Build.VERSION.SDK_INT < 34) {
                    @Suppress("DEPRECATION")
                    child.recycle()
                }
            }
        }
    }

    companion object {
        const val DEFAULT_GRACE_MILLIS = 3 * 60_000L
        private const val MAX_DEPTH = 24
        private const val MAX_NODES = 300

        private val GUARDED_EXTRA = setOf("com.google.android.packageinstaller", "com.android.packageinstaller")
        private val DEVICE_ADMIN_CLASSES = listOf("DeviceAdminAdd", "DeviceAdminSettings", "DeviceAdminDetails")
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
