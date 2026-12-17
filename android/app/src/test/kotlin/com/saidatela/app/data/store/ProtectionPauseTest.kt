package com.saidatela.app.data.store

import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import com.saidatela.app.data.model.DeviceState
import com.saidatela.app.data.model.ProtectionRequest
import com.saidatela.app.data.model.ProtectionState
import com.saidatela.app.sync.hasActiveGuardianPause
import org.junit.Test

/**
 * Pause + pending report vs a concurrent server state (the lost guardian code pause race): a heartbeat response that predates
 * a local pause must never resume the device, and the server state wins again once the report was delivered.
 */
class ProtectionPauseTest {

    private val preferences = InMemoryDataStore()
    private val stateStore = StateStore(preferences, CoroutineScope(Dispatchers.Unconfined))

    private val active = ProtectionState(active = true)

    private val pause = ProtectionState(active = false, disabledAt = "2026-10-04T10:00:00.000Z", disabledBy = "code", reactivateAt = "2026-10-04T10:10:00.000Z")

    private val pauseReport = ProtectionRequest(active = false, method = "code", reactivateAfterMinutes = 10)

    private fun state(protection: ProtectionState) = DeviceState(protection = protection)

    @Test
    fun `guardian pause stops authorizing consent at its deadline even if protection has not resumed`() {
        val deadline = Instant.parse(pause.reactivateAt!!)
        assertTrue(hasActiveGuardianPause(pause, deadline.minusSeconds(1)))
        assertFalse(hasActiveGuardianPause(pause, deadline))
        assertFalse(hasActiveGuardianPause(active, deadline.minusSeconds(1)))
        assertFalse(hasActiveGuardianPause(pause.copy(reactivateAt = null), deadline.minusSeconds(1)))
        assertFalse(hasActiveGuardianPause(pause.copy(disabledBy = null), deadline.minusSeconds(1)))
    }

    @Test
    fun `a local pause survives a server state that predates it`() = runBlocking<Unit> {
        stateStore.save(state(active))

        // Atomic write: the pause and its pending report land together (ProtectionManager.pauseWithGuardianCode).
        stateStore.applyLocalProtection(pause, pauseReport)

        // A heartbeat whose response was computed before the pause arrives afterwards (SyncManager.applyState).
        stateStore.saveServerState(state(active))

        val stored = stateStore.read()
        assertEquals(false, stored?.protection?.active)
        assertEquals("code", stored?.protection?.disabledBy)
        assertNotNull(stateStore.pendingProtection())
    }

    @Test
    fun `the server state wins again once the report was delivered`() = runBlocking {
        stateStore.save(state(active))
        stateStore.applyLocalProtection(pause, pauseReport)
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

    @Test
    fun `clearing a sent pause does not drop a newer identical one`() = runBlocking {
        stateStore.save(state(active))
        val first = stateStore.applyLocalProtection(pause, pauseReport)
        val second = stateStore.applyLocalProtection(pause, pauseReport)
        assertNotEquals(first, second)

        stateStore.clearPendingProtectionIf(first)

        assertEquals(pauseReport, stateStore.pendingProtection())
        assertEquals(second, stateStore.peekPendingProtection()?.generation)
    }

    @Test
    fun `a protection retry deadline survives a new store over the same data`() = runBlocking {
        val deadline = 1_700_000_000_000L
        stateStore.setProtectionRetryAt(deadline)
        val reloaded = StateStore(preferences, CoroutineScope(Dispatchers.Unconfined))
        assertEquals(deadline, reloaded.protectionRetryAt())
    }
}
