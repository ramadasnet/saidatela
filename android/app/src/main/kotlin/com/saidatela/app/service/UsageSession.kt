package com.saidatela.app.service

import android.os.SystemClock
import java.time.Instant
import java.time.LocalDate
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import com.saidatela.app.data.store.StateStore
import com.saidatela.app.data.store.UsageStore
import com.saidatela.app.data.model.AppUsageEntry
import com.saidatela.app.data.model.DeviceState
import com.saidatela.app.domain.ForegroundAppUsage
import com.saidatela.app.domain.TimeRules
import com.saidatela.app.domain.UsageTracker

/**
 * Runtime owner of the usage counter: keeps the UsageTracker in memory (monotonic clock), rolls the day over at
 * family midnight and persists the counter to the UsageStore. `clock` is the wall clock (injectable for tests).
 */
class UsageSession(
    private val usageStore: UsageStore,
    private val stateStore: StateStore,
    private val clock: () -> Instant = { Instant.now() }
) {
    private val mutex = Mutex()
    private val tracker = UsageTracker()
    private val foregroundUsage = ForegroundAppUsage()
    private var lastPersistedSeconds = -1
    private var lastPersistAt = 0L
    private var lastAppPersistAt = 0L

    @Volatile
    private var isRestored = false

    /** Family date the counter belongs to. */
    @Volatile
    var date: String = ""
        private set

    /** Effective date for heartbeats and calculations, falling back to today if not yet restored. */
    val effectiveDate: String
        get() = date.ifBlank { TimeRules.formatDate(today()) }

    /** Local counter when the server allowance was last received (anchor for the offline estimate). */
    @Volatile
    var usedAtSync: Int = 0
        private set

    /** Seconds counted so far today, including the running interval. */
    fun usedSeconds(): Int = tracker.snapshot(SystemClock.elapsedRealtime())

    /** Today's date in the family timezone (falls back to the device timezone when no state exists). */
    fun today(): LocalDate = TimeRules.now(stateStore.current?.timezone, clock()).toLocalDate()

    /** Loads the persisted counter, discarding it when it belongs to another day. Idempotent: loads only once. */
    suspend fun restore() = mutex.withLock {
        if (!isRestored) restoreLocked()
    }

    /** Reads the stored day and initialises the counter. Callers must hold the mutex. */
    private suspend fun restoreLocked() {
        val stored = usageStore.read()
        val today = TimeRules.formatDate(today())
        date = today
        if (stored.date == today) {
            tracker.reset(stored.usedSeconds, SystemClock.elapsedRealtime())
            foregroundUsage.restore(usageStore.appMillis(today))
            usedAtSync = stored.localUsedAtSync
        } else {
            tracker.reset(0, SystemClock.elapsedRealtime())
            foregroundUsage.reset()
            usedAtSync = 0
            usageStore.setUsedSeconds(today, 0)
        }
        lastPersistedSeconds = tracker.snapshot(SystemClock.elapsedRealtime())
        isRestored = true
    }

    /** Starts or stops counting depending on whether the foreground app consumes allowance. */
    fun setCounting(counting: Boolean) {
        val now = SystemClock.elapsedRealtime()
        if (counting) tracker.start(now) else tracker.stop(now)
    }

    /** Records a foreground sample and returns any app that just crossed the Timeline threshold. */
    suspend fun sampleApp(appId: String?, focusGeneration: Long): String? = mutex.withLock {
        if (!isRestored) restoreLocked()
        val now = SystemClock.elapsedRealtime()
        val wall = TimeRules.now(stateStore.current?.timezone, clock())
        val today = TimeRules.formatDate(wall.toLocalDate())
        if (today != date) rolloverLocked(today)
        val midnight = wall.toLocalDate().atStartOfDay(wall.zone).toInstant()
        val dayStartedAt = now - (wall.toInstant().toEpochMilli() - midnight.toEpochMilli())
        val reportAfterMillis = (stateStore.current?.config?.appUsedAfterSeconds ?: 300) * 1000L
        val session = foregroundUsage.sample(appId, now, dayStartedAt, focusGeneration, reportAfterMillis)
        if (now - lastAppPersistAt >= PERSIST_INTERVAL_MILLIS && (appId != null || session != null)) {
            persistLocked(now)
        }
        session
    }

    /** Takes the app totals only for the date and child in the heartbeat snapshot. */
    suspend fun appUsage(reportDate: String, childId: String): List<AppUsageEntry> = mutex.withLock {
        if (date != reportDate || stateStore.read()?.device?.childId != childId) return@withLock emptyList()
        foregroundUsage.totalsMillis().entries
            .map { AppUsageEntry(it.key, (it.value / 1000).coerceAtMost(86_400).toInt()) }
            .filter { it.usedSeconds > 0 }
            .sortedByDescending { it.usedSeconds }
            .take(500)
    }

    /** Discards per-app totals before making a new assignment visible to the uploader. */
    suspend fun saveServerState(server: DeviceState): DeviceState = mutex.withLock {
        if (stateStore.read()?.device?.childId != server.device.childId) {
            foregroundUsage.reset()
            usageStore.clearAppMillis()
        }
        stateStore.saveServerState(server)
    }

    /** Called every second by the monitor: handles midnight rollover and persists periodically. */
    suspend fun tick() {
        if (!isRestored) return
        val today = TimeRules.formatDate(today())
        if (today != date) {
            rollover(today)
        }
        val now = SystemClock.elapsedRealtime()
        val seconds = tracker.snapshot(now)
        if (seconds != lastPersistedSeconds && now - lastPersistAt >= PERSIST_INTERVAL_MILLIS) {
            persist()
        }
    }

    /** Writes the counter to disk. Restores first when called before [restore], so an unrestored session can never wipe the stored day. */
    suspend fun persist() = mutex.withLock {
        if (!isRestored) restoreLocked()
        persistLocked(SystemClock.elapsedRealtime())
    }

    private suspend fun persistLocked(now: Long) {
        val seconds = tracker.snapshot(now)
        usageStore.setUsedSeconds(date, seconds, foregroundUsage.totalsMillis())
        lastPersistedSeconds = seconds
        lastPersistAt = now
        lastAppPersistAt = now
    }

    /** Records the sync anchors after a heartbeat that returned an allowance for the current date. */
    suspend fun markSynced(serverUsedSeconds: Int) = mutex.withLock {
        if (!isRestored) restoreLocked()
        val local = tracker.snapshot(SystemClock.elapsedRealtime())
        usedAtSync = local
        usageStore.markSynced(date, local, serverUsedSeconds)
    }

    /**
     * Drops the in-memory counter and clears the stored day. Unlink must do both under this lock: a later
     * persist would otherwise write the previous child's counter back over the cleared store.
     */
    suspend fun resetAfterUnlink() = mutex.withLock {
        isRestored = false
        date = ""
        usedAtSync = 0
        tracker.reset(0, SystemClock.elapsedRealtime())
        foregroundUsage.reset()
        lastAppPersistAt = 0L
        lastPersistedSeconds = -1
        usageStore.clear()
    }

    /** Resets the counter for a new family day. */
    private suspend fun rollover(newDate: String) = mutex.withLock {
        if (newDate != date) rolloverLocked(newDate)
    }

    private suspend fun rolloverLocked(newDate: String) {
        date = newDate
        usedAtSync = 0
        tracker.reset(0, SystemClock.elapsedRealtime())
        foregroundUsage.newDay()
        usageStore.setUsedSeconds(newDate, 0)
        lastPersistedSeconds = 0
        lastPersistAt = SystemClock.elapsedRealtime()
    }

    companion object {
        private const val PERSIST_INTERVAL_MILLIS = 10_000L
    }
}
