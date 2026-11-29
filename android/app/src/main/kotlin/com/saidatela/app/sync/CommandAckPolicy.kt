package com.saidatela.app.sync

import com.saidatela.app.data.model.CommandAckRequest
import com.saidatela.app.data.model.PendingCommandAck

/**
 * Decides what to do with a server command. A failed effect is not marked handled, so a resend retries it
 * instead of reporting success. An acknowledgement that is already queued is left as it is.
 */
object CommandAckPolicy {
    data class Decision(val ack: CommandAckRequest, val markHandled: Boolean, val replaceQueuedAck: Boolean)

    fun decide(alreadyHandled: Boolean, queued: PendingCommandAck?, effect: CommandAckRequest?): Decision {
        if (alreadyHandled) {
            if (queued != null) {
                return Decision(CommandAckRequest(queued.result, queued.error), markHandled = false, replaceQueuedAck = false)
            }
            return Decision(CommandAckRequest("ok"), markHandled = false, replaceQueuedAck = true)
        }
        val ack = effect ?: CommandAckRequest("failed", "Command effect failed")
        return Decision(ack, markHandled = ack.result == "ok", replaceQueuedAck = true)
    }
}
