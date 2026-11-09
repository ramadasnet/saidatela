package net.ramadasnet.saidatela.system

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import net.ramadasnet.saidatela.data.store.AutoLocationFix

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
}
