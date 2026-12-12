package com.saidatela.app.service

import android.view.accessibility.AccessibilityWindowInfo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Shared view of the current foreground package, fed by the accessibility service (or the UsageStats fallback). */
class ForegroundTracker {

    private val mutableCurrent = MutableStateFlow<String?>(null)
    private val mutableVisible = MutableStateFlow<Set<String>>(emptySet())

    /** Current foreground package, null when unknown. */
    val current: StateFlow<String?> = mutableCurrent

    /**
     * Packages with a visible application window (the focused app plus side-by-side and picture-in-picture
     * windows on multi-window devices like tablets and Googlebooks). Fed by the accessibility service only.
     */
    val visible: StateFlow<Set<String>> = mutableVisible

    /** True while the accessibility service is connected (preferred, real time source). */
    @Volatile
    var accessibilityConnected: Boolean = false

    /** Screen interactive state, maintained by the monitor service. */
    @Volatile
    var screenOn: Boolean = true

    @Volatile
    private var currentTransient: Boolean = false
    @Volatile
    private var lastFocusedPackage: String? = null
    @Volatile
    var focusGeneration: Long = 0
        private set

    /** The focused app for usage tracking, including while an overlay leaves it visible. */
    fun usagePackage(): String? {
        val currentPackage = current.value
        return if (isTransient(currentPackage)) lastFocusedPackage?.takeIf { it in visible.value } else currentPackage
    }

    /**
     * Updates the foreground package. `transient` marks a temporary system window drawn over the app underneath
     * (notification shade, volume dialog, heads-up notification, keyboard): it is reported as the current package
     * like before, but [isTransient] lets callers tell it apart from a real app switch.
     */
    fun update(packageName: String?, transient: Boolean = false) {
        currentTransient = transient && packageName != null
        if (!transient && packageName != lastFocusedPackage) {
            lastFocusedPackage = packageName
            focusGeneration++
        }
        mutableCurrent.value = packageName
    }

    /** True when `packageName` is the current foreground package and it came from a transient system window. */
    fun isTransient(packageName: String?): Boolean = packageName != null && currentTransient && mutableCurrent.value == packageName

    /** Updates the set of packages with a visible application window. */
    fun updateVisible(packages: Set<String>) {
        mutableVisible.value = packages
    }

    companion object {
        private const val SYSTEM_UI_PACKAGE = "com.android.systemui"

        private val TRANSIENT_WINDOW_TYPES = setOf(
            AccessibilityWindowInfo.TYPE_SYSTEM,
            AccessibilityWindowInfo.TYPE_INPUT_METHOD,
            AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY,
            AccessibilityWindowInfo.TYPE_SPLIT_SCREEN_DIVIDER
        )

        /**
         * True for a window that only overlays the app underneath instead of replacing it: system windows (shade,
         * volume, heads-up), the keyboard, accessibility overlays and the split screen divider. When the window type
         * is unknown (not yet in the window list), System UI is assumed to be such an overlay. Activities, including
         * Recents and the launcher, are application windows and stay real foreground changes.
         */
        fun isTransientWindow(windowType: Int?, packageName: String): Boolean =
            if (windowType != null) windowType in TRANSIENT_WINDOW_TYPES else packageName == SYSTEM_UI_PACKAGE
    }
}
