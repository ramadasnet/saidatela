package com.saidatela.app.system

import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import org.junit.Test

class BatteryCadenceTest {
    @Test
    fun `saving starts strictly below ten percent on battery power`() {
        assertTrue(BatteryCadence.shouldSave(99, 1_000, plugged = 0, charging = false))
        assertFalse(BatteryCadence.shouldSave(100, 1_000, plugged = 0, charging = false))
        assertFalse(BatteryCadence.shouldSave(9, 100, plugged = 1, charging = false))
        assertFalse(BatteryCadence.shouldSave(9, 100, plugged = 0, charging = true))
        assertFalse(BatteryCadence.shouldSave(-1, 100, plugged = 0, charging = false))
        assertFalse(BatteryCadence.shouldSave(9, 0, plugged = 0, charging = false))
    }

    @Test
    fun `saving stretches routine intervals by half and normal cadence is unchanged`() {
        for ((normal, saving) in listOf(60_000L to 90_000L, 900_000L to 1_350_000L, 300_000L to 450_000L)) {
            assertEquals(normal, BatteryCadence.intervalMillis(normal, saving = false))
            assertEquals(saving, BatteryCadence.intervalMillis(normal, saving = true))
        }
    }
}
