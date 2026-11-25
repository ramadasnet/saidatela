package net.ramadasnet.saidatela.sync

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HeartbeatFlightTest {
    @Test
    fun overlappingCallersShareFailureAndLaterCallCanRetry() = runBlocking {
        val flight = HeartbeatFlight(this)
        val started = CompletableDeferred<Unit>()
        val finish = CompletableDeferred<Unit>()
        var sends = 0
        val first = async {
            flight.run {
                sends++
                started.complete(Unit)
                finish.await()
                false
            }
        }
        started.await()
        val overlapping = async(start = CoroutineStart.UNDISPATCHED) { flight.run { error("Duplicate send") } }
        finish.complete(Unit)
        assertFalse(first.await())
        assertFalse(overlapping.await())
        assertTrue(flight.run { sends++; true })
        assertEquals(2, sends)
    }

    @Test
    fun newerPushGetsAFollowUpSharedByItsWorker() = runBlocking {
        val flight = HeartbeatFlight(this)
        val started = CompletableDeferred<Unit>()
        val finish = CompletableDeferred<Unit>()
        val first = async {
            flight.run {
                started.complete(Unit)
                finish.await()
                true
            }
        }
        started.await()
        val receivedAt = 2L
        var followUps = 0
        val followUp: suspend () -> Boolean = { followUps++; true }
        val push = async(start = CoroutineStart.UNDISPATCHED) { flight.run(receivedAt, followUp) }
        val worker = async(start = CoroutineStart.UNDISPATCHED) { flight.run(receivedAt, followUp) }
        finish.complete(Unit)
        assertTrue(first.await())
        assertTrue(push.await())
        assertTrue(worker.await())
        assertEquals(1, followUps)
    }
}
