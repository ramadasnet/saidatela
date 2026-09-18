package net.ramadasnet.chapperone.domain

/**
 * Accumulates seconds of counted foreground usage. Pure and clock agnostic: the caller passes timestamps.
 * Counting is active between `start` and `stop`; `snapshot` returns the total including the running interval.
 */
class UsageTracker(initialSeconds: Int = 0) {

    @Volatile
    private var accumulatedMillis: Long = initialSeconds * 1000L
    @Volatile
    private var countingSinceMillis: Long? = null

    /** True while an interval is being counted. */
    val isCounting: Boolean
        get() = countingSinceMillis != null

    /** Starts counting (no-op when already counting). */
    @Synchronized
    fun start(nowMillis: Long) {
        if (countingSinceMillis == null) {
            countingSinceMillis = nowMillis
        }
    }

    /** Stops counting and folds the running interval into the total. */
    @Synchronized
    fun stop(nowMillis: Long) {
        val since = countingSinceMillis ?: return
        accumulatedMillis += maxOf(0L, nowMillis - since)
        countingSinceMillis = null
    }

    /** Total counted seconds including the running interval. */
    @Synchronized
    fun snapshot(nowMillis: Long): Int {
        val running = countingSinceMillis?.let { maxOf(0L, nowMillis - it) } ?: 0L
        return ((accumulatedMillis + running) / 1000L).toInt()
    }

    /** Replaces the total (day rollover or restore from disk) while keeping the counting flag. */
    @Synchronized
    fun reset(seconds: Int, nowMillis: Long) {
        accumulatedMillis = seconds * 1000L
        if (countingSinceMillis != null) {
            countingSinceMillis = nowMillis
        }
    }
}
