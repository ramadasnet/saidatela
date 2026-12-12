package com.saidatela.app.domain

/** Tracks focused-app time separately from the screen-time allowance. */
internal class ForegroundAppUsage {
    private var appId: String? = null
    private var startedAt = 0L
    private var sampledAt = 0L
    private var reported = false
    private var focusGeneration = 0L
    private val totals = mutableMapOf<String, Long>()

    fun restore(millis: Map<String, Long>) {
        reset()
        totals.putAll(millis)
    }

    fun reset() {
        totals.clear()
        appId = null
    }

    fun newDay() {
        totals.clear()
    }

    fun totalsMillis(): Map<String, Long> = totals.toMap()

    /** Returns the app only once per uninterrupted session, strictly after five minutes. */
    fun sample(nextApp: String?, now: Long, dayStartedAt: Long = Long.MIN_VALUE, generation: Long = 0): String? {
        val previous = appId
        val interrupted = previous != null && previous == nextApp && generation != focusGeneration
        var longSession: String? = null
        if (interrupted) {
            appId = null
        } else if (previous != null) {
            val elapsed = now - sampledAt
            if (elapsed in 0..MAX_SAMPLE_GAP) {
                val todayMillis = (now - maxOf(sampledAt, dayStartedAt)).coerceAtLeast(0)
                totals[previous] = (totals[previous] ?: 0) + todayMillis
                if (!reported && now - startedAt > LONG_SESSION_MILLIS) {
                    reported = true
                    longSession = previous
                }
            } else {
                appId = null
            }
        }
        if (appId != nextApp) {
            appId = nextApp
            startedAt = now
            reported = false
        }
        focusGeneration = generation
        sampledAt = now
        return longSession
    }

    private companion object {
        const val MAX_SAMPLE_GAP = 5_000L
        const val LONG_SESSION_MILLIS = 300_000L
    }
}
