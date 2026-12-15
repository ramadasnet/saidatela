package com.saidatela.app.system

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import com.saidatela.app.data.store.AutoLocationFix

class AutoLocationGuardTest {

    @Test
    fun firstAutomaticFixIsAccepted() {
        assertTrue(AutoLocationGuard.shouldSend(1_000L, null, 52.52, 13.405, 10.0))
    }

    @Test
    fun intervalAndMovementGuardsUsePersistedAutomaticFix() {
        val previous = AutoLocationFix(1_000L, 52.52, 13.405, 10.0)
        assertFalse(AutoLocationGuard.shouldSend(1_000L + 299_999L, previous, 52.522, 13.405, 10.0))
        assertFalse(AutoLocationGuard.shouldSend(1_000L + 300_000L, previous, 52.5205, 13.405, 10.0))
        assertTrue(AutoLocationGuard.shouldSend(1_000L + 300_000L, previous, 52.522, 13.405, 10.0))
    }

    @Test
    fun accuracyIsPartOfMovementThreshold() {
        val previous = AutoLocationFix(1_000L, 0.0, 0.0, 200.0)
        assertFalse(AutoLocationGuard.shouldSend(301_000L, previous, 0.001, 0.0, 200.0))
    }

    @Test
    fun lowBatteryIntervalUsesThePersistedBaseline() {
        val previous = AutoLocationFix(1_000L, 52.52, 13.405, 10.0)
        val interval = BatteryCadence.intervalMillis(AutoLocationGuard.MIN_INTERVAL_MILLIS, saving = true)
        assertFalse(AutoLocationGuard.shouldSend(301_000L, previous, 52.522, 13.405, 10.0, interval))
        assertTrue(AutoLocationGuard.shouldSend(451_000L, previous, 52.522, 13.405, 10.0, interval))
    }

    @Test
    fun stationaryDestinationCanBeReportedAfterNormalCadenceResumes() {
        val interval = AutoLocationGuard.MIN_INTERVAL_MILLIS
        val request = LocationReporter.autoLocationRequest(interval)
        assertEquals(0f, request.minUpdateDistanceMeters)
        assertEquals(interval, request.minUpdateIntervalMillis)

        val previous = AutoLocationFix(1_000L, 52.52, 13.405, 10.0)
        assertFalse(AutoLocationGuard.shouldSend(181_000L, previous, 52.522, 13.405, 10.0))
        assertTrue(AutoLocationGuard.shouldSend(481_000L, previous, 52.522, 13.405, 10.0))
    }
}
