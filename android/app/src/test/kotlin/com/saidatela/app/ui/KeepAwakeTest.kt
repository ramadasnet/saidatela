package net.ramadasnet.saidatela.ui

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Re-poking the block screen must replace the previous timeout instead of letting it expire. */
class KeepAwakeTest {

    @Test
    fun `poke restarts the awake window`() {
        val posted = mutableListOf<Long>()
        var removed = 0
        var awake = false
        val keepAwake = KeepAwake(
            holdMillis = 60_000L,
            postDelayed = { _, delay -> posted += delay },
            removeCallbacks = { removed += 1 },
            setAwake = { awake = it }
        )

        keepAwake.poke()
        keepAwake.poke()

        assertTrue(awake)
        assertEquals(listOf(60_000L, 60_000L), posted)
        assertEquals(2, removed)
    }
}
