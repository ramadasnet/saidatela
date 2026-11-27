package net.ramadasnet.saidatela.service

import android.os.SystemClock
import java.time.Instant
import java.time.LocalDate
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import net.ramadasnet.saidatela.data.store.StateStore
import net.ramadasnet.saidatela.data.store.UsageStore
import net.ramadasnet.saidatela.domain.TimeRules
import net.ramadasnet.saidatela.domain.UsageTracker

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
    private var lastPersistedSeconds = -1
    private var lastPersistAt = 0L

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
            usedAtSync = stored.localUsedAtSync
        } else {
            tracker.reset(0, SystemClock.elapsedRealtime())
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
        val seconds = tracker.snapshot(SystemClock.elapsedRealtime())
        usageStore.setUsedSeconds(date, seconds)
        lastPersistedSeconds = seconds
        lastPersistAt = SystemClock.elapsedRealtime()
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
        lastPersistedSeconds = -1
        usageStore.clear()
    }

    /** Resets the counter for a new family day. */
    private suspend fun rollover(newDate: String) = mutex.withLock {
        date = newDate
        usedAtSync = 0
        tracker.reset(0, SystemClock.elapsedRealtime())
        usageStore.setUsedSeconds(newDate, 0)
        lastPersistedSeconds = 0
        lastPersistAt = SystemClock.elapsedRealtime()
    }

    companion object {
        private const val PERSIST_INTERVAL_MILLIS = 10_000L
    }
}
