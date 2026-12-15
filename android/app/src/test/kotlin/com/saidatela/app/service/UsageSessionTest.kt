package com.saidatela.app.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import java.time.Instant
import java.time.LocalDate
import kotlin.test.assertEquals
import com.saidatela.app.data.model.DeviceState
import com.saidatela.app.data.model.DeviceInfo
import com.saidatela.app.data.store.InMemoryDataStore
import com.saidatela.app.data.store.StateStore
import com.saidatela.app.data.store.UsageStore
import com.saidatela.app.domain.TimeRules
import org.junit.Test

/**
 * Usage counter persistence: a fresh process may persist (heartbeat) before the monitor service restores the
 * session, and the family day rolls over at midnight. The stored counter and its sync anchors must survive both.
 */
class UsageSessionTest {

    private val dataStore = InMemoryDataStore()

    /** One instant for seeding and for the session, so a UTC midnight during the test cannot split them. */
    private val fixedNow = Instant.parse("2026-06-15T12:00:00Z")

    private fun usageStore() = UsageStore(dataStore)

    private fun session() = UsageSession(usageStore(), StateStore(dataStore, CoroutineScope(Dispatchers.Unconfined))) { fixedNow }

    private fun today() = TimeRules.formatDate(TimeRules.now(null, fixedNow).toLocalDate())

    @Test
    fun `persist before restore never wipes the stored day`() = runBlocking {
        val day = today()
        usageStore().setUsedSeconds(day, 3400)

        // HeartbeatWorker scenario: a fresh process persists before MonitorService restores the session.
        val usage = session()
        usage.persist()

        val stored = usageStore().read()
        assertEquals(day, stored.date)
        assertEquals(3400, stored.usedSeconds)
    }

    @Test
    fun `restore keeps the counter and anchors of the same day`() = runBlocking {
        val day = today()
        usageStore().setUsedSeconds(day, 1200)
        usageStore().markSynced(day, 1200, 3000)

        val usage = session()
        usage.restore()

        assertEquals(day, usage.date)
        assertEquals(1200, usage.usedSeconds())
        assertEquals(1200, usage.usedAtSync)
    }

    @Test
    fun `restore discards the counter of a previous day`() = runBlocking {
        usageStore().setUsedSeconds("2020-01-01", 3400)

        val usage = session()
        usage.restore()

        assertEquals(today(), usage.date)
        assertEquals(0, usage.usedSeconds())
        val stored = usageStore().read()
        assertEquals(usage.date, stored.date)
        assertEquals(0, stored.usedSeconds)
        assertEquals(0, stored.localUsedAtSync)
    }

    @Test
    fun `markSynced records the local and server anchors`() = runBlocking {
        val usage = session()
        usage.restore()
        usage.markSynced(500)

        val stored = usageStore().read()
        assertEquals(usage.date, stored.date)
        assertEquals(usage.usedAtSync, stored.localUsedAtSync)
        assertEquals(500, stored.serverUsedAtSync)
    }

    @Test
    fun `midnight rollover restarts the counter and resets the anchors`() = runBlocking {
        val stateStore = StateStore(dataStore, CoroutineScope(Dispatchers.Unconfined))
        stateStore.save(DeviceState(timezone = "UTC"))
        stateStore.state.first { it?.timezone == "UTC" }

        var now = Instant.parse("2026-10-04T21:00:00Z")
        val usage = UsageSession(usageStore(), stateStore) { now }

        val day = TimeRules.formatDate(LocalDate.of(2026, 10, 4))
        usageStore().setUsedSeconds(day, 1200)
        usageStore().markSynced(day, 1200, 3000)
        usage.restore()
        assertEquals(day, usage.date)
        assertEquals(1200, usage.usedSeconds())
        assertEquals(1200, usage.usedAtSync)

        // Family midnight: the counter and both sync anchors restart for the new day.
        now = Instant.parse("2026-10-05T02:00:00Z")
        usage.tick()

        val newDay = TimeRules.formatDate(LocalDate.of(2026, 10, 5))
        assertEquals(newDay, usage.date)
        assertEquals(0, usage.usedSeconds())
        assertEquals(0, usage.usedAtSync)
        val stored = usageStore().read()
        assertEquals(newDay, stored.date)
        assertEquals(0, stored.usedSeconds)
        assertEquals(0, stored.localUsedAtSync)
        assertEquals(0, stored.serverUsedAtSync)
    }

    @Test
    fun `child reassignment clears persisted and in-memory app usage without resetting allowance`() = runBlocking {
        val day = today()
        val stateStore = StateStore(dataStore, CoroutineScope(Dispatchers.Unconfined))
        val old = DeviceState(device = DeviceInfo(childId = "old"))
        stateStore.save(old)
        usageStore().setUsedSeconds(day, 1200, mapOf("app" to 42_000L))
        val usage = UsageSession(usageStore(), stateStore) { fixedNow }
        usage.restore()

        usage.saveServerState(old)
        assertEquals(42, usage.appUsage(day, "old").single().usedSeconds)
        assertEquals(emptyList(), usage.appUsage(day, "new"))

        usage.saveServerState(old.copy(device = old.device.copy(childId = "new")))
        assertEquals(emptyList(), usage.appUsage(day, "new"))
        assertEquals(emptyList(), usage.appUsage(day, "old"))
        assertEquals(emptyMap(), usageStore().appMillis(day))
        usage.persist()
        assertEquals(emptyMap(), usageStore().appMillis(day))
        assertEquals(1200, usageStore().read().usedSeconds)
    }

    @Test
    fun `unlink drops the in memory counter so the next persist cannot restore it`() = runBlocking {
        val day = today()
        usageStore().setUsedSeconds(day, 3400)
        val usage = session()
        usage.restore()
        assertEquals(3400, usage.usedSeconds())

        usage.resetAfterUnlink()
        usage.persist()

        val stored = usageStore().read()
        assertEquals(0, stored.usedSeconds)
        assertEquals(0, usage.usedSeconds())
    }
}
