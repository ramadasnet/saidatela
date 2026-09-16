package net.ramadasnet.chapperone.sync

import android.util.Log
import java.time.Instant
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import net.ramadasnet.chapperone.data.api.ApiException
import net.ramadasnet.chapperone.data.api.DeviceApi
import net.ramadasnet.chapperone.data.model.DeviceEvent
import net.ramadasnet.chapperone.data.model.EventsRequest
import net.ramadasnet.chapperone.data.store.QueueStore

/** Records timeline events in the offline queue and flushes them to the server with exponential backoff. */
class EventReporter(
    private val api: DeviceApi,
    private val queueStore: QueueStore,
    private val onUnauthorized: suspend () -> Unit
) {
    private val mutex = Mutex()
    private var nextAttemptAt: Long = 0L
    private var backoffMillis: Long = MIN_BACKOFF

    /** Queues an event with the current timestamp and tries to flush right away. */
    suspend fun record(type: String, data: Map<String, String?> = emptyMap()) {
        queueStore.enqueueEvent(DeviceEvent(type = type, at = Instant.now().toString(), data = data))
        flush()
    }

    /** Sends the queued events when the backoff allows it. Returns true when the queue is empty afterwards. */
    suspend fun flush(force: Boolean = false): Boolean = mutex.withLock {
        val now = System.currentTimeMillis()
        if (!force && now < nextAttemptAt) return false
        val pending = queueStore.pendingEvents()
        if (pending.isEmpty()) return true
        try {
            api.sendEvents(EventsRequest(pending))
            queueStore.removeEvents(pending)
            backoffMillis = MIN_BACKOFF
            nextAttemptAt = 0L
            true
        } catch (error: ApiException) {
            if (error.isUnauthorized) {
                onUnauthorized()
                return false
            }
            if (error.statusCode == 429) {
                scheduleRetry((error.retryAfterSeconds ?: 60) * 1000L)
            } else if (error.statusCode in 400..499) {
                // The batch is rejected for good: drop it instead of retrying forever.
                Log.w(TAG, "Events rejected by the server (${error.statusCode}), dropping ${pending.size} events")
                queueStore.removeEvents(pending)
            } else {
                scheduleRetry(backoffMillis)
            }
            false
        } catch (error: Exception) {
            scheduleRetry(backoffMillis)
            false
        }
    }

    /** Postpones the next attempt and doubles the backoff up to the maximum. */
    private fun scheduleRetry(delayMillis: Long) {
        nextAttemptAt = System.currentTimeMillis() + delayMillis
        backoffMillis = minOf(MAX_BACKOFF, backoffMillis * 2)
    }

    companion object {
        private const val TAG = "EventReporter"
        private const val MIN_BACKOFF = 30_000L
        private const val MAX_BACKOFF = 30 * 60_000L
    }
}
