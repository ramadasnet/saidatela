package net.ramadasnet.saidatela.sync

import kotlinx.coroutines.runBlocking
import net.ramadasnet.saidatela.data.model.AppsRequest
import org.junit.Assert.assertEquals
import org.junit.Test

class AppInventoryCacheTest {
    @Test
    fun scansOnlyWhenForcedExpiredUnobservedOrInvalidated() = runBlocking {
        val cache = AppInventoryCache()
        var scans = 0
        suspend fun signature(now: Long, force: Boolean = false): String =
            cache.get(force, now, maxAge = 10) { AppsRequest(emptyList()) to (++scans).toString() }.signature

        assertEquals("1", signature(0))
        assertEquals("2", signature(1))
        cache.setObserved(true)
        assertEquals("3", signature(2))
        assertEquals("3", signature(3))
        cache.invalidate()
        assertEquals("4", signature(4))
        assertEquals("5", signature(5, force = true))
        assertEquals("5", signature(14))
        assertEquals("6", signature(15))
        cache.setObserved(false)
        assertEquals("7", signature(16))
    }
}
