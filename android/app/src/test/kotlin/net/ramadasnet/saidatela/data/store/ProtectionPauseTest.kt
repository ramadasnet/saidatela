package net.ramadasnet.saidatela.data.store

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import net.ramadasnet.saidatela.data.model.DeviceState
import net.ramadasnet.saidatela.data.model.ProtectionRequest
import net.ramadasnet.saidatela.data.model.ProtectionState
import org.junit.Test

/**
 * Pause + pending report vs a concurrent server state (the lost PIN pause race): a heartbeat response that predates
 * a local pause must never resume the device, and the server state wins again once the report was delivered.
 */
class ProtectionPauseTest {

    private val stateStore = StateStore(InMemoryDataStore(), CoroutineScope(Dispatchers.Unconfined))

    private val active = ProtectionState(active = true)

    private val pause = ProtectionState(active = false, disabledAt = "2026-10-04T10:00:00.000Z", disabledBy = "pin", reactivateAt = "2026-10-04T10:10:00.000Z")

    private val pinReport = ProtectionRequest(active = false, method = "pin", reactivateAfterMinutes = 10)

    private fun state(protection: ProtectionState) = DeviceState(protection = protection)

    @Test
    fun `a local pause survives a server state that predates it`() = runBlocking<Unit> {
        stateStore.save(state(active))

        // Atomic write: the pause and its pending report land together (ProtectionManager.disableWithPin).
        stateStore.applyLocalProtection(pause, pinReport)

        // A heartbeat whose response was computed before the pause arrives afterwards (SyncManager.applyState).
        stateStore.saveServerState(state(active))

        val stored = stateStore.read()
        assertEquals(false, stored?.protection?.active)
        assertEquals("pin", stored?.protection?.disabledBy)
        assertNotNull(stateStore.pendingProtection())
    }

    @Test
    fun `the server state wins again once the report was delivered`() = runBlocking {
        stateStore.save(state(active))
        stateStore.applyLocalProtection(pause, pinReport)
        stateStore.clearPendingProtection()

        stateStore.saveServerState(state(active))

        assertEquals(true, stateStore.read()?.protection?.active)
        assertEquals(null, stateStore.pendingProtection())
    }

    @Test
    fun `without a pending report the server state wins immediately`() = runBlocking {
        stateStore.save(state(pause))

        stateStore.saveServerState(state(active))

        assertEquals(true, stateStore.read()?.protection?.active)
    }
}
