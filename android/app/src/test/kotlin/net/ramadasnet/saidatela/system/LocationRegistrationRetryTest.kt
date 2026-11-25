package net.ramadasnet.saidatela.system

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LocationRegistrationRetryTest {
    @Test
    fun failuresBackOffToAtMostThirtySeconds() {
        val retry = LocationRegistrationRetry()
        var now = 0L
        for (delay in listOf(5_000L, 10_000L, 20_000L, 30_000L, 30_000L)) {
            assertTrue(retry.isReady(now))
            retry.failed(now)
            assertFalse(retry.isReady(now + delay - 1))
            now += delay
        }
        assertTrue(retry.isReady(now))
    }

    @Test
    fun resetPermitsAnImmediateAttemptAtTheInitialDelay() {
        val retry = LocationRegistrationRetry()
        retry.failed(0)
        retry.failed(5_000)
        retry.reset()
        assertTrue(retry.isReady(5_000))
        retry.failed(5_000)
        assertTrue(retry.isReady(10_000))
    }
}
