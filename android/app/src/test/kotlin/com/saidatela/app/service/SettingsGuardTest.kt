package com.saidatela.app.service

import kotlin.test.assertFalse
import kotlin.test.assertTrue
import com.saidatela.app.system.PermissionId
import org.junit.Test

class SettingsGuardTest {
    private val guard = SettingsGuard("Saidatela", "Saidatela protection")
    private val settings = "com.android.settings"

    @Test
    fun `onboarding does not leave sensitive settings open`() {
        assertTrue(guard.isProtectedScreen(settings, "SpaActivity", listOf("Saidatela", "Force stop"), onboarding = true))
        assertTrue(guard.isProtectedScreen(settings, "DevelopmentSettingsActivity", emptyList(), onboarding = true))
        assertTrue(guard.isProtectedScreen(settings, "SubSettings", emptyList(), windowTitle = "Date & time", onboarding = true))
        assertFalse(guard.isProtectedScreen(settings, "Settings", listOf("Users", "VPN"), onboarding = true))
    }

    @Test
    fun `an accessibility request permits its toggle but not the stop dialog or app info`() {
        guard.startPermissionRequest(PermissionId.ACCESSIBILITY)

        assertFalse(guard.isProtectedScreen(settings, "SubSettings", listOf("Saidatela protection", "Use Saidatela protection"), settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, "AlertDialog", listOf("Stop Saidatela protection?", "Stop"), settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, "SpaActivity", listOf("Saidatela", "Uninstall"), settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, "SubSettings", listOf("Wi-Fi"), settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, "SubSettings", listOf("Use another service"), settingsBlocked = true))

        guard.finishPermissionRequest()
        assertTrue(guard.isProtectedScreen(settings, "SubSettings", listOf("Saidatela protection", "Use Saidatela protection")))
    }

    @Test
    fun `localized accessibility stop dialogs match accessibilityLabel`() {
        val deGuard = SettingsGuard("Saidatela", "Saidatela-Schutz")
        deGuard.startPermissionRequest(PermissionId.ACCESSIBILITY)
        assertTrue(deGuard.isProtectedScreen(settings, "AlertDialog", listOf("Saidatela-Schutz beenden?", "OK"), windowTitle = "Barrierefreiheit", settingsBlocked = true))
        assertTrue(deGuard.isProtectedScreen(settings, "AlertDialog", listOf("Saidatela-Schutz", "Stopp"), settingsBlocked = true))

        val ptGuard = SettingsGuard("Saidatela", "Proteção Saidatela")
        ptGuard.startPermissionRequest(PermissionId.ACCESSIBILITY)
        assertTrue(ptGuard.isProtectedScreen(settings, "AlertDialog", listOf("Parar Proteção Saidatela?", "OK"), windowTitle = "Acessibilidade", settingsBlocked = true))
    }

    @Test
    fun `device admin request permits activation but never deactivation`() {
        guard.startPermissionRequest(PermissionId.DEVICE_ADMIN)
        val activate = listOf("Saidatela", "Activate this device admin app")

        assertFalse(guard.isProtectedScreen(settings, "DeviceAdminAdd", activate, settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, "DeviceAdminAdd", listOf("Saidatela", "Deactivate"), adminActive = true))
        assertTrue(guard.isProtectedScreen(settings, "DeviceAdminSettings", activate))
    }

    @Test
    fun `Settings flow matches the pending permission only`() {
        guard.startPermissionRequest(PermissionId.OVERLAY)
        assertFalse(guard.isProtectedScreen(settings, "SpaActivity", listOf("Saidatela"), windowTitle = "Display over other apps", settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, "SpaActivity", listOf("Other app", "Allow display over other apps"), windowTitle = "Display over other apps", settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, "UsageAccessSettingsActivity", listOf("Usage access"), settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, "VpnSettingsActivity", listOf("Saidatela"), settingsBlocked = true))
        assertTrue(guard.isProtectedScreen("com.android.vending", "Listing", listOf("Saidatela", "Uninstall")))
    }

    @Test
    fun `VPN consent does not authorize the active VPN controls`() {
        guard.startPermissionRequest(PermissionId.VPN)
        assertFalse(guard.isProtectedScreen("com.android.vpndialogs", "ConfirmDialog", listOf("Connection request")))
        assertTrue(guard.isProtectedScreen("com.android.vpndialogs", "ManageDialog", listOf("Disconnect")))
    }
}
