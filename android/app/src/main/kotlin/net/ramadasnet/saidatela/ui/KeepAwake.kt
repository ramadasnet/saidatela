package net.ramadasnet.saidatela.ui

/**
 * Holds a "keep awake" flag for a short time after each interaction. Reusing a singleTask screen
 * (a new intent) must restart the window, or the screen turns off moments after the child reopens a blocked app.
 */
class KeepAwake(
    private val holdMillis: Long,
    private val postDelayed: (Runnable, Long) -> Unit,
    private val removeCallbacks: (Runnable) -> Unit,
    private val setAwake: (Boolean) -> Unit
) {
    private val release = Runnable { setAwake(false) }

    /** Starts or restarts the awake window. */
    fun poke() {
        setAwake(true)
        removeCallbacks(release)
        postDelayed(release, holdMillis)
    }

    /** Drops a pending release (the screen is going away). */
    fun cancel() {
        removeCallbacks(release)
    }
}
