package net.ramadasnet.chapperone.service

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Shared view of the current foreground package, fed by the accessibility service (or the UsageStats fallback). */
class ForegroundTracker {

    private val mutableCurrent = MutableStateFlow<String?>(null)

    /** Current foreground package, null when unknown. */
    val current: StateFlow<String?> = mutableCurrent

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
}
