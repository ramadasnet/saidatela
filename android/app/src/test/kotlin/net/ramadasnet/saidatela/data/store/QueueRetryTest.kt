package net.ramadasnet.saidatela.data.store

import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals

/** Ack backoff has to be visible to the next process, not only the SyncManager that received the 429. */
class QueueRetryTest {

    @Test
    fun `an ack retry deadline survives a new store over the same data`() = runBlocking {
        val preferences = InMemoryDataStore()
        val first = QueueStore(preferences)
        val deadline = 1_700_000_000_000L
        first.setAckRetryAt(deadline)

        val second = QueueStore(preferences)
        assertEquals(deadline, second.ackRetryAt())

        second.setAckRetryAt(0L)
        assertEquals(0L, QueueStore(preferences).ackRetryAt())
    }
}
