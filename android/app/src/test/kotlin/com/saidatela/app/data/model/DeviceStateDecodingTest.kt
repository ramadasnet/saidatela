package com.saidatela.app.data.model

import com.saidatela.app.data.api.AppJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceStateDecodingTest {

    @Test
    fun `automatic tracking defaults off and parses server flag`() {
        assertFalse(AppJson.decodeFromString(DeviceState.serializer(), """{"config": {}}""").config.autoLocation)
        assertTrue(AppJson.decodeFromString(DeviceState.serializer(), """{"config": {"autoLocation": true}}""").config.autoLocation)
        assertFalse(AppJson.decodeFromString(DeviceState.serializer(), """{"config": {"autoLocation": false}}""").config.autoLocation)
    }

    @Test
    fun `location address is optional and plan rejection is decoded`() {
        val legacy = """{"latitude":1,"longitude":2,"at":"2026-09-16T00:00:00Z"}"""
        assertNull(AppJson.decodeFromString(LocationRequest.serializer(), legacy).address)
        val request = AppJson.decodeFromString(LocationRequest.serializer(), legacy.dropLast(1) + """, "address":"Main Street 12, Berlin"}""")
        assertEquals("Main Street 12, Berlin", request.address)
        val response = AppJson.decodeFromString(OkResponse.serializer(), """{"ok":true,"ignored":true,"reason":"plan"}""")
        assertTrue(response.ignored)
        assertEquals("plan", response.reason)
    }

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
        // A missing timeRequests (older servers) means the child may still ask for more time.
        assertTrue(state.config.bonuses!!.timeRequests)
        val disabled = AppJson.decodeFromString(DeviceState.serializer(), """{"config": {"bonuses": {"count": 5, "period": "month", "minutes": 30, "maxPerDay": 2, "timeRequests": false}}}""")
        assertFalse(disabled.config.bonuses!!.timeRequests)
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
