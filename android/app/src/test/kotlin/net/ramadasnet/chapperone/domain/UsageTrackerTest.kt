package net.ramadasnet.chapperone.domain

import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import org.junit.Test

/** Counting intervals with an injected clock. */
class UsageTrackerTest {

    @Test
    fun `counts only while started`() {
        val tracker = UsageTracker()
        tracker.start(0L)
        assertTrue(tracker.isCounting)
        assertEquals(10, tracker.snapshot(10_000L))
        tracker.stop(10_000L)
        assertFalse(tracker.isCounting)
        assertEquals(10, tracker.snapshot(50_000L))
        tracker.start(50_000L)
        assertEquals(15, tracker.snapshot(55_000L))
    }

    @Test
    fun `start is idempotent and stop without start is a no-op`() {
        val tracker = UsageTracker(initialSeconds = 5)
        tracker.stop(1_000L)
        assertEquals(5, tracker.snapshot(1_000L))
        tracker.start(1_000L)
        tracker.start(4_000L)
        assertEquals(8, tracker.snapshot(4_000L))
    }

    @Test
    fun `reset replaces the total and keeps counting`() {
        val tracker = UsageTracker(initialSeconds = 100)
        tracker.start(0L)
        tracker.reset(0, 20_000L)
        assertTrue(tracker.isCounting)
        assertEquals(3, tracker.snapshot(23_000L))
    }
}
