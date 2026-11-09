package net.ramadasnet.saidatela.service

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

    /** Updates the foreground package. */
    fun update(packageName: String?) {
        mutableCurrent.value = packageName
    }

    /** Updates the set of packages with a visible application window. */
    fun updateVisible(packages: Set<String>) {
        mutableVisible.value = packages
    }
}
