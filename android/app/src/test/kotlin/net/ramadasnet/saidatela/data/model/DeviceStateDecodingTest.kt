package net.ramadasnet.saidatela.data.model

import net.ramadasnet.saidatela.data.api.AppJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceStateDecodingTest {

    @Test
    fun `decodes the time bonus configuration and counters`() {
        val state = AppJson.decodeFromString(
            DeviceState.serializer(),
            """
            {
              "revision": "r1",
              "config": {"bonuses": {"count": 5, "period": "month", "minutes": 30, "maxPerDay": 2}},
              "bonuses": {"count": 5, "period": "month", "minutes": 30, "maxPerDay": 2, "periodStart": "2026-09-01", "periodEnd": "2026-09-30", "usedInPeriod": 3, "usedToday": 1, "remaining": 2, "availableToday": 1}
            }
            """.trimIndent()
        )

        assertEquals(BonusConfig(count = 5, period = "month", minutes = 30, maxPerDay = 2), state.config.bonuses)
        val bonuses = state.bonuses!!
        assertEquals("2026-09-01", bonuses.periodStart)
        assertEquals("2026-09-30", bonuses.periodEnd)
        assertEquals(3, bonuses.usedInPeriod)
        assertEquals(1, bonuses.usedToday)
        assertEquals(2, bonuses.remaining)
        assertEquals(1, bonuses.availableToday)
        assertFalse(bonuses.isWeekly)
    }

    @Test
    fun `decodes weekly bonuses`() {
        val bonuses = AppJson.decodeFromString(DeviceState.serializer(), """{"bonuses": {"count": 2, "period": "week", "minutes": 15, "maxPerDay": 1, "remaining": 0}}""").bonuses!!

        assertTrue(bonuses.isWeekly)
        assertEquals(0, bonuses.remaining)
    }

    @Test
    fun `bonuses are null when null or absent (older cached states)`() {
        val explicit = AppJson.decodeFromString(DeviceState.serializer(), """{"config": {"bonuses": null}, "bonuses": null}""")
        val absent = AppJson.decodeFromString(DeviceState.serializer(), """{"revision": "r1", "config": {}}""")

        assertNull(explicit.config.bonuses)
        assertNull(explicit.bonuses)
        assertNull(absent.config.bonuses)
        assertNull(absent.bonuses)
    }

    @Test
    fun `privacy mode is decoded and defaults off for older states`() {
        val enabled = AppJson.decodeFromString(DeviceState.serializer(), """{"config": {"privacyMode": true}}""")
        val absent = AppJson.decodeFromString(DeviceState.serializer(), """{"config": {}}""")

        assertTrue(enabled.config.privacyMode)
        assertFalse(absent.config.privacyMode)
    }
}
