package com.saidatela.app.sync

import android.util.Log
import java.time.Instant
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import com.saidatela.app.data.api.ApiException
import com.saidatela.app.data.api.DeviceApi
import com.saidatela.app.data.model.DeviceEvent
import com.saidatela.app.data.model.EventsRequest
import com.saidatela.app.data.store.QueueStore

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
    suspend fun record(type: String, data: Map<String, String?> = emptyMap(), force: Boolean = false) {
        enqueue(type, data)
        flush(force = force)
    }

    /** Queues an event without sending it, for callers that must not wait on the network. */
    suspend fun enqueue(type: String, data: Map<String, String?> = emptyMap(), at: Instant = Instant.now()) {
        queueStore.enqueueEvent(DeviceEvent(type = type, at = at.toString(), data = data))
    }

    /** Sends the queued events when the backoff allows it. Returns true when the queue is empty afterwards. */
    suspend fun flush(force: Boolean = false): Boolean = mutex.withLock {
        val now = System.currentTimeMillis()
        if (!force && now < nextAttemptAt) return false
        val pending = queueStore.pendingEvents()
        for (batch in pending.chunked(MAX_BATCH_SIZE)) {
            try {
                api.sendEvents(EventsRequest(batch))
                queueStore.removeEvents(batch)
                backoffMillis = MIN_BACKOFF
                nextAttemptAt = 0L
            } catch (error: ApiException) {
                if (error.isUnauthorized) {
                    onUnauthorized()
                    return false
                }
                if (error.statusCode == 429) {
                    scheduleRetry((error.retryAfterSeconds ?: 60) * 1000L)
                } else if (error.statusCode in 400..499) {
                    // The batch is rejected for good: drop it instead of retrying forever.
                    Log.w(TAG, "Events rejected by the server (${error.statusCode}), dropping ${batch.size} events")
                    queueStore.removeEvents(batch)
                } else {
                    scheduleRetry(backoffMillis)
                }
                return false
            } catch (error: Exception) {
                scheduleRetry(backoffMillis)
                return false
            }
        }
        true
    }

    /** Postpones the next attempt and doubles the backoff up to the maximum. */
    private fun scheduleRetry(delayMillis: Long) {
        nextAttemptAt = System.currentTimeMillis() + delayMillis
        backoffMillis = minOf(MAX_BACKOFF, backoffMillis * 2)
    }

    companion object {
        private const val TAG = "EventReporter"
        private const val MAX_BATCH_SIZE = 100
        private const val MIN_BACKOFF = 30_000L
        private const val MAX_BACKOFF = 30 * 60_000L
    }
}
