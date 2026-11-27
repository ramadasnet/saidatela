package net.ramadasnet.saidatela.sync

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async

internal class HeartbeatFlight(private val scope: CoroutineScope) {
    private data class Flight(val notBefore: Long, val result: Deferred<Boolean>)

    private var inFlight: Flight? = null

    suspend fun run(notBefore: Long = 0L, send: suspend () -> Boolean): Boolean {
        while (true) {
            val request = synchronized(this) {
                inFlight?.takeUnless { it.result.isCompleted } ?: Flight(
                    notBefore, scope.async(start = CoroutineStart.LAZY) { send() }
                ).also { inFlight = it }
            }
            val result = request.result.await()
            if (request.notBefore >= notBefore) return result
        }
    }
}
