package net.ramadasnet.saidatela.domain

import kotlin.test.Test
import kotlin.test.assertEquals

/** Allowance warnings, including the moment the remaining time hits zero. */
class AllowanceNoticesTest {

    @Test
    fun `ranges include exhaustion and skip time that is still comfortable`() {
        assertEquals(false to false, AllowanceNotices.crossed(15 * 60 + 1))
        assertEquals(true to false, AllowanceNotices.crossed(15 * 60))
        assertEquals(true to false, AllowanceNotices.crossed(5 * 60 + 1))
        assertEquals(true to true, AllowanceNotices.crossed(5 * 60))
        assertEquals(true to true, AllowanceNotices.crossed(0))
    }
}
