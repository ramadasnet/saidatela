package com.saidatela.app.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ForegroundAppUsageTest {
    @Test
    fun usesTheConfiguredTimelineThresholdWithoutChangingTotals() {
        val usage = ForegroundAppUsage()
        assertNull(usage.sample("a", 0, reportAfterMillis = 2_000))
        assertNull(usage.sample("a", 2_000, reportAfterMillis = 2_000))
        assertEquals("a", usage.sample("a", 3_000, reportAfterMillis = 2_000))
        assertNull(usage.sample("a", 4_000, reportAfterMillis = 2_000))
        assertEquals(mapOf("a" to 4_000L), usage.totalsMillis())
    }

    @Test
    fun countsTimePerAppAndReportsOnlyOnceAfterStrictlyFiveConsecutiveMinutes() {
        val usage = ForegroundAppUsage()
        for (now in 0L..300_000L step 1_000) assertNull(usage.sample("a", now))
        assertEquals("a", usage.sample("a", 301_000))
        assertNull(usage.sample("b", 302_000))
        assertNull(usage.sample(null, 304_000))
        assertEquals(mapOf("a" to 302_000L, "b" to 2_000L), usage.totalsMillis())
    }

    @Test
    fun lockingSwitchingAndMissedSamplesBreakContinuity() {
        val usage = ForegroundAppUsage()
        for (now in 0L..299_000L step 1_000) assertNull(usage.sample("a", now))
        assertNull(usage.sample(null, 300_000))
        assertNull(usage.sample("a", 301_000))
        assertNull(usage.sample("a", 700_000))
        for (now in 701_000L..999_000L step 1_000) assertNull(usage.sample("a", now))
        assertNull(usage.sample("b", 1_000_000))
        assertNull(usage.sample("a", 1_001_000))
        assertEquals(mapOf("a" to 600_000L, "b" to 1_000L), usage.totalsMillis())
    }

    @Test
    fun switchingAwayAndBackBetweenSamplesBreaksContinuity() {
        val usage = ForegroundAppUsage()
        for (now in 0L..300_000L step 1_000) assertNull(usage.sample("a", now, generation = 1))
        assertNull(usage.sample("a", 301_000, generation = 3))
        assertEquals(mapOf("a" to 300_000L), usage.totalsMillis())
    }

    @Test
    fun midnightSplitsDailyTotalsWithoutSplittingForegroundSession() {
        val usage = ForegroundAppUsage()
        for (now in 0L..299_000L step 1_000) assertNull(usage.sample("a", now))
        usage.newDay()
        assertEquals("a", usage.sample("a", 301_000, dayStartedAt = 300_000))
        assertEquals(mapOf("a" to 1_000L), usage.totalsMillis())
    }
}
