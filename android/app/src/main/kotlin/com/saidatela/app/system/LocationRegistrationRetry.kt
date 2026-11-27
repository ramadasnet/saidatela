package net.ramadasnet.saidatela.system

internal class LocationRegistrationRetry {
    private var retryAt = 0L
    private var delayMillis = INITIAL_DELAY_MILLIS

    fun isReady(now: Long): Boolean = now >= retryAt

    fun failed(now: Long) {
        retryAt = now + delayMillis
        delayMillis = (delayMillis * 2).coerceAtMost(MAX_DELAY_MILLIS)
    }

    fun reset() {
        retryAt = 0L
        delayMillis = INITIAL_DELAY_MILLIS
    }

    private companion object {
        const val INITIAL_DELAY_MILLIS = 5_000L
        const val MAX_DELAY_MILLIS = 30_000L
    }
}
