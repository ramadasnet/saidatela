package net.ramadasnet.saidatela.system

import kotlin.test.assertEquals
import org.junit.Test

class PermissionIdTest {

    @Test
    fun `only usage access and overlay are required`() {
        assertEquals(listOf("usage_access", "overlay"), PermissionId.entries.filter { it.required }.map { it.wireId })
    }

    @Test
    fun `wire ids match the server contract`() {
        assertEquals(
            listOf("usage_access", "accessibility", "overlay", "device_admin", "notifications", "location", "background_location", "battery", "vpn"),
            PermissionId.entries.map { it.wireId }
        )
    }
}
