package net.ramadasnet.saidatela.sync

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import net.ramadasnet.saidatela.data.model.CommandAckRequest
import net.ramadasnet.saidatela.data.model.PendingCommandAck

/** Failed command effects must be retried, and a queued failure must not be replaced with ok. */
class CommandAckPolicyTest {

    @Test
    fun `a failed effect is not marked handled`() {
        val decision = CommandAckPolicy.decide(alreadyHandled = false, queued = null, effect = CommandAckRequest("failed", "location"))
        assertEquals("failed", decision.ack.result)
        assertEquals("location", decision.ack.error)
        assertFalse(decision.markHandled)
        assertTrue(decision.replaceQueuedAck)
    }

    @Test
    fun `a successful effect is marked handled`() {
        val decision = CommandAckPolicy.decide(alreadyHandled = false, queued = null, effect = CommandAckRequest("ok"))
        assertTrue(decision.markHandled)
        assertEquals("ok", decision.ack.result)
    }

    @Test
    fun `a resend keeps the queued failure`() {
        val queued = PendingCommandAck(commandId = "c1", result = "failed", error = "location")
        val decision = CommandAckPolicy.decide(alreadyHandled = true, queued = queued, effect = null)
        assertEquals("failed", decision.ack.result)
        assertFalse(decision.replaceQueuedAck)
        assertFalse(decision.markHandled)
    }

    @Test
    fun `a lost successful acknowledgement is requeued as ok`() {
        val decision = CommandAckPolicy.decide(alreadyHandled = true, queued = null, effect = null)
        assertEquals("ok", decision.ack.result)
        assertTrue(decision.replaceQueuedAck)
    }
}
