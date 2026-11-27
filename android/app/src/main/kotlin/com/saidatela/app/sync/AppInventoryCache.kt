package net.ramadasnet.saidatela.sync

import java.util.concurrent.atomic.AtomicInteger
import net.ramadasnet.saidatela.data.model.AppsRequest

internal class AppInventoryCache {
    data class Snapshot(val request: AppsRequest, val signature: String, val generation: Int, val scannedAt: Long)

    private val generation = AtomicInteger()
    @Volatile
    private var observed = false
    private var snapshot: Snapshot? = null

    fun invalidate() {
        generation.incrementAndGet()
    }

    fun setObserved(active: Boolean) {
        invalidate()
        observed = active
    }

    suspend fun get(force: Boolean, now: Long, maxAge: Long, collect: suspend () -> Pair<AppsRequest, String>): Snapshot {
        val currentGeneration = generation.get()
        snapshot?.let {
            if (!force && observed && it.generation == currentGeneration && now - it.scannedAt < maxAge) return it
        }
        val (request, signature) = collect()
        return Snapshot(request, signature, currentGeneration, now).also { snapshot = it }
    }
}
