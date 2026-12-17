package com.saidatela.app.system

import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import org.junit.Test

class PermissionIdTest {

    @Test
    fun `accessibility requires consent to the current disclosure`() {
        assertFalse(hasCurrentAccessibilityConsent(0))
        assertTrue(hasCurrentAccessibilityConsent(1))
        assertFalse(hasCurrentAccessibilityConsent(2))
    }

    @Test
    fun `only usage access and overlay are required`() {
        assertEquals(listOf("usage_access", "overlay"), PermissionId.entries.filter { it.required }.map { it.wireId })
    }

    @Test
    fun `wire ids match the server contract`() {
        assertEquals(
            listOf("usage_access", "accessibility", "overlay", "device_admin", "notifications", "location", "background_location", "battery"),
            PermissionId.entries.map { it.wireId }
        )
    }
}
