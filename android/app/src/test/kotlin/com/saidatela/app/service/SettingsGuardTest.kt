package com.saidatela.app.service

import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import com.saidatela.app.system.PermissionId
import org.junit.Test

class SettingsGuardTest {
    private val guard = SettingsGuard("Saidatela", "Saidatela protection")
    private val own = "com.saidatela.app"
    private val settings = "com.android.settings"

    @Test
    fun `Private DNS controls are guarded only after setup while using the configured profile`() {
        val dialog = "android.app.AlertDialog"
        assertTrue(guard.isProtectedScreen(settings, dialog, emptyList(), protectPrivateDns = true, privateDnsControl = true))
        assertFalse(guard.isProtectedScreen(settings, dialog, emptyList(), onboarding = true, protectPrivateDns = true, privateDnsControl = true))
        assertFalse(guard.isProtectedScreen(settings, dialog, emptyList(), privateDnsControl = true))
        assertFalse(guard.isProtectedScreen(settings, "NetworkDashboardActivity", listOf("Private DNS"), protectPrivateDns = true))
    }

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
        assertTrue(deGuard.isProtectedScreen(settings, "AlertDialog", listOf("„Saidatela-Schutz“ beenden?", "OK"), windowTitle = "Barrierefreiheit", settingsBlocked = true))
        assertTrue(deGuard.isProtectedScreen(settings, "AlertDialog", listOf("Möchtest du Saidatela-Schutz beenden?", "OK"), windowTitle = "Barrierefreiheit", settingsBlocked = true))
        assertTrue(deGuard.isProtectedScreen(settings, "AlertDialog", listOf("Möchtest du den Dienst „Saidatela-Schutz“ deaktivieren?", "OK"), windowTitle = "Barrierefreiheit", settingsBlocked = true))
        assertTrue(deGuard.isProtectedScreen(settings, "AlertDialog", listOf("Saidatela-Schutz", "Stopp"), settingsBlocked = true))
        assertFalse(deGuard.isProtectedScreen(settings, "AlertDialog", listOf("Möchtest du My Saidatela-Schutz beenden?", "OK"), windowTitle = "Barrierefreiheit", settingsBlocked = false))
        assertFalse(deGuard.isProtectedScreen(settings, "AlertDialog", listOf("Saidatela-Schutz", "„Saidatela-Schutz“ volle Kontrolle über dein Gerät gewähren?", "Zulassen", "Ablehnen"), windowTitle = "Barrierefreiheit", settingsBlocked = true))

        val ptGuard = SettingsGuard("Saidatela", "Proteção Saidatela")
        ptGuard.startPermissionRequest(PermissionId.ACCESSIBILITY)
        assertTrue(ptGuard.isProtectedScreen(settings, "AlertDialog", listOf("Parar Proteção Saidatela?", "OK"), windowTitle = "Acessibilidade", settingsBlocked = true))
        assertTrue(ptGuard.isProtectedScreen(settings, "AlertDialog", listOf("Parar \"Proteção Saidatela\"?", "OK"), windowTitle = "Acessibilidade", settingsBlocked = true))
        assertTrue(ptGuard.isProtectedScreen(settings, "AlertDialog", listOf("Deseja parar \"Proteção Saidatela\"?", "OK"), windowTitle = "Acessibilidade", settingsBlocked = true))
        assertFalse(ptGuard.isProtectedScreen(settings, "AlertDialog", listOf("Parar \"Proteção Saidatela Extra\"?", "OK"), windowTitle = "Acessibilidade", settingsBlocked = false))
        assertFalse(ptGuard.isProtectedScreen(settings, "AlertDialog", listOf("Proteção Saidatela", "Permitir que \"Proteção Saidatela\" tenha controle total do seu dispositivo?", "Permitir", "Negar"), windowTitle = "Acessibilidade", settingsBlocked = true))

        val enGuard = SettingsGuard("Saidatela", "Saidatela protection")
        enGuard.startPermissionRequest(PermissionId.ACCESSIBILITY)
        assertTrue(enGuard.isProtectedScreen(settings, "AlertDialog", listOf("Stop \"Saidatela protection\"?", "OK"), windowTitle = "Accessibility", settingsBlocked = true))
        assertTrue(enGuard.isProtectedScreen(settings, "AlertDialog", listOf("Do you want to turn off 'Saidatela protection'?", "OK"), windowTitle = "Accessibility", settingsBlocked = true))
        assertFalse(enGuard.isProtectedScreen(settings, "AlertDialog", listOf("Saidatela protection", "Allow \"Saidatela protection\" to have full control of your device?", "Allow", "Deny"), windowTitle = "Accessibility", settingsBlocked = true))

        val frGuard = SettingsGuard("Saidatela", "Protection Saidatela")
        frGuard.startPermissionRequest(PermissionId.ACCESSIBILITY)
        assertTrue(frGuard.isProtectedScreen(settings, "AlertDialog", listOf("Voulez-vous arrêter «\u00A0Protection Saidatela\u00A0»\u202F?", "OK"), windowTitle = "Accessibility", settingsBlocked = true))
        assertFalse(frGuard.isProtectedScreen(settings, "AlertDialog", listOf("Protection Saidatela", "Autoriser «\u00A0Protection Saidatela\u00A0» à avoir un contrôle total ?", "Autoriser", "Refuser"), windowTitle = "Accessibility", settingsBlocked = true))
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
    fun `usage access allows Saidatela's direct detail and the stock German list fallback`() {
        guard.startPermissionRequest(PermissionId.USAGE_ACCESS)
        val detailClass = "com.android.settings.Settings\$AppUsageAccessSettingsActivity"
        val germanSwitch = "Zugriff auf Nutzungsdaten gewähren"

        assertFalse(guard.isProtectedScreen(settings, detailClass, listOf("Saidatela", "Unrecognized switch label"), settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, detailClass, listOf("Other app", "Unrecognized switch label"), settingsBlocked = true))
        assertFalse(guard.isProtectedScreen(settings, "SubSettings", listOf("Saidatela", germanSwitch), settingsBlocked = true))
        assertTrue(guard.isProtectedScreen(settings, "SubSettings", listOf("Other app", germanSwitch), settingsBlocked = true))
        assertFalse(guard.isProtectedScreen(settings, "SubSettings", listOf("Saidatela"), windowTitle = "Apps mit Nutzungsdatenzugriff", settingsBlocked = true))
    }

    @Test
    fun `app info and OEM uninstall dialogs are protected even when Settings are not blocked`() {
        assertTrue(guard.isProtectedScreen(settings, "com.android.settings.applications.InstalledAppDetails", listOf("Saidatela"), settingsBlocked = false))
        assertTrue(guard.isProtectedScreen(settings, "SubSettings", listOf("Saidatela"), windowTitle = "App info", settingsBlocked = false))
        assertTrue(guard.isGuardedPackage("com.samsung.android.packageinstaller"))
        assertTrue(guard.isGuardedPackage("com.miui.packageinstaller"))
        assertTrue(guard.isProtectedScreen("com.samsung.android.packageinstaller", "UninstallerActivity", listOf("Saidatela", "OK"), settingsBlocked = false))
    }

    @Test
    fun `OEM package installers record AOSP uninstaller activity classes but ignore View classes`() {
        val aospUninstaller = "com.android.packageinstaller.UninstallerActivity"
        for (pkg in listOf(
            "com.google.android.packageinstaller",
            "com.samsung.android.packageinstaller",
            "com.miui.packageinstaller",
            "com.oplus.appdetail",
            "com.coloros.appdetail"
        )) {
            assertTrue(SettingsGuard.isGuardedActivityClass(pkg, aospUninstaller), "Expected $aospUninstaller to be recorded for $pkg")
            assertTrue(guard.isProtectedScreen(pkg, aospUninstaller, listOf("Saidatela", "OK"), settingsBlocked = false))
            assertFalse(SettingsGuard.isGuardedActivityClass(pkg, "android.widget.TextView"))
            assertFalse(SettingsGuard.isGuardedActivityClass(pkg, "android.widget.FrameLayout"))
            assertFalse(SettingsGuard.isGuardedActivityClass(pkg, "androidx.recyclerview.widget.RecyclerView"))
            assertFalse(SettingsGuard.isGuardedActivityClass(pkg, "android.app.AlertDialog"))
            assertFalse(SettingsGuard.isGuardedActivityClass(pkg, ""))
        }
        assertTrue(SettingsGuard.isGuardedActivityClass(settings, "com.android.settings.applications.InstalledAppDetails"))
    }

    @Test
    fun `other apps whose label contains Saidatela are not blocked on App info, uninstall or Play Store screens`() {
        val guardWithPkg = SettingsGuard("Saidatela", "Saidatela protection", own)
        val installer = "com.google.android.packageinstaller"
        val uninstaller = "com.android.packageinstaller.UninstallerActivity"

        // App info screens for another app ("Saidatela Notes") must stay allowed, including non-EN/DE/PT locales.
        assertFalse(guardWithPkg.isProtectedScreen(settings, "com.android.settings.applications.InstalledAppDetails", listOf("Saidatela Notes", "Uninstall", "Force stop")))
        assertFalse(guardWithPkg.isProtectedScreen(settings, "com.android.settings.applications.InstalledAppDetails", listOf("Saidatela Notes", "Désinstaller"), windowTitle = "Informations sur l'appli"))
        assertFalse(guardWithPkg.isProtectedScreen(settings, "SubSettings", listOf("Saidatela Notes", "Force stop"), windowTitle = "App info"))
        assertFalse(guardWithPkg.isProtectedScreen(settings, "SpaActivity", listOf("Saidatela Notes", "Uninstall")))

        // Saidatela's own App info screen is still blocked, including French labels and package-name display.
        assertTrue(guardWithPkg.isProtectedScreen(settings, "com.android.settings.applications.InstalledAppDetails", listOf("Saidatela", "Désinstaller"), windowTitle = "Informations sur l'appli"))
        assertTrue(guardWithPkg.isProtectedScreen(settings, "com.android.settings.applications.InstalledAppDetails", listOf("com.saidatela.app", "Désinstaller")))
        assertFalse(guardWithPkg.isProtectedScreen(settings, "com.android.settings.applications.InstalledAppDetails", listOf("com.saidatela.app.notes", "Uninstall")))

        // Uninstall dialogs, device admin and Play Store differentiate Saidatela from Saidatela Notes and My Saidatela.
        assertFalse(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Saidatela Notes", "OK")))
        assertFalse(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Do you want to uninstall Saidatela Notes?", "OK")))
        assertFalse(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Do you want to uninstall My Saidatela?", "OK")))
        assertFalse(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Möchtest du Saidatela Notes deinstallieren?", "OK")))
        assertFalse(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Möchtest du My Saidatela deinstallieren?", "OK")))
        assertFalse(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("My Saidatela deinstallieren?", "OK")))
        assertTrue(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Do you want to uninstall Saidatela?", "OK")))
        assertTrue(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Do you want to uninstall 'Saidatela'?", "OK")))
        assertTrue(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Möchtest du Saidatela deinstallieren?", "OK")))
        assertTrue(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Möchten Sie Saidatela deinstallieren?", "OK")))
        assertTrue(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Möchtest du die App „Saidatela“ deinstallieren?", "OK")))
        assertTrue(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Saidatela deinstallieren?", "OK")))
        assertFalse(guardWithPkg.isProtectedScreen(settings, "DeviceAdminAdd", listOf("Saidatela Notes", "Deactivate"), adminActive = true))
        assertFalse(guardWithPkg.isProtectedScreen("com.android.vending", "Listing", listOf("Saidatela Notes", "Uninstall")))

        // Accessibility stop prefix does not match another app whose name starts with Saidatela.
        guardWithPkg.startPermissionRequest(PermissionId.ACCESSIBILITY)
        assertFalse(guardWithPkg.isProtectedScreen(settings, "AlertDialog", listOf("Stop Saidatela Notes?", "Stop"), settingsBlocked = false))
    }

    @Test
    fun `French Play Store and dialog labels block Saidatela while preserving apostrophes`() {
        val guardWithPkg = SettingsGuard("Saidatela", "Protection Saidatela", own)
        val installer = "com.google.android.packageinstaller"
        val uninstaller = "com.android.packageinstaller.UninstallerActivity"

        // Play Store listing in French blocks Saidatela but not Saidatela Notes.
        assertTrue(guardWithPkg.isProtectedScreen("com.android.vending", "Listing", listOf("Saidatela", "Désinstaller")))
        assertTrue(guardWithPkg.isProtectedScreen("com.android.vending", "Listing", listOf("Saidatela", "Désactiver")))
        assertFalse(guardWithPkg.isProtectedScreen("com.android.vending", "Listing", listOf("Saidatela Notes", "Désinstaller")))

        // Settings SpaActivity / AlertDialog in French with ASCII and typographic apostrophes.
        assertTrue(guardWithPkg.isProtectedScreen(settings, "SpaActivity", listOf("Saidatela", "Forcer l'arrêt")))
        assertTrue(guardWithPkg.isProtectedScreen(settings, "SpaActivity", listOf("Saidatela", "Forcer l\u2019arrêt")))
        assertTrue(guardWithPkg.isProtectedScreen(settings, "AlertDialog", listOf("Forcer l'arrêt de Saidatela ?", "OK")))
        assertTrue(guardWithPkg.isProtectedScreen(settings, "AlertDialog", listOf("Forcer l\u2019arrêt de Saidatela\u202F?", "OK")))
        assertTrue(guardWithPkg.isProtectedScreen(settings, "AlertDialog", listOf("Forcer l'arrêt de 'Saidatela' ?", "OK")))
        assertFalse(guardWithPkg.isProtectedScreen(settings, "AlertDialog", listOf("Forcer l'arrêt de Saidatela Notes ?", "OK")))

        // French uninstall dialog with guillemets and non-breaking spaces.
        assertTrue(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Voulez-vous désinstaller «\u00A0Saidatela\u00A0»\u202F?", "OK")))
        assertFalse(guardWithPkg.isProtectedScreen(installer, uninstaller, listOf("Voulez-vous désinstaller «\u00A0Saidatela Notes\u00A0»\u202F?", "OK")))
    }

    @Test
    fun `third party VPN disconnect stays available after onboarding`() {
        val dialogTexts = listOf("Other VPN", "Disconnect", "OK")
        assertFalse(guard.isProtectedScreen("com.android.vpndialogs", "com.android.vpndialogs.ManageDialog", dialogTexts))
        assertFalse(guard.isProtectedScreen("com.android.vpndialogs", "android.app.AlertDialog", dialogTexts))
        assertFalse(guard.isGuardedPackage("com.android.vpndialogs"))
    }

    @Test
    fun `permission request clears when foreground leaves the flow or returns to Saidatela`() {
        guard.startPermissionRequest(PermissionId.USAGE_ACCESS)
        // Before Settings opens, staying in Saidatela keeps the request alive.
        guard.onForeground(own, own)
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)

        // Entering Settings marks the flow as started.
        guard.onForeground(settings, own)
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)

        // Returning to Saidatela after entering Settings clears the request.
        guard.onForeground(own, own)
        assertNull(guard.requestedPermission)

        // Leaving Settings via Home or Recents clears the request immediately.
        guard.startPermissionRequest(PermissionId.ACCESSIBILITY)
        guard.onForeground(settings, own)
        guard.onForeground("com.google.android.apps.nexuslauncher", own)
        assertNull(guard.requestedPermission)

        guard.startPermissionRequest(PermissionId.BACKGROUND_LOCATION)
        guard.onForeground("com.google.android.permissioncontroller", own)
        assertEquals(PermissionId.BACKGROUND_LOCATION, guard.requestedPermission)
        guard.onForeground(own, own)
        assertNull(guard.requestedPermission)
    }

    @Test
    fun `transient system windows keep the permission request until the flow is really left`() {
        val systemUi = "com.android.systemui"
        val keyboard = "com.google.android.inputmethod.latin"

        guard.startPermissionRequest(PermissionId.USAGE_ACCESS)
        // A heads-up notification before Settings opens keeps the request, and the flow still starts afterwards.
        guard.onForeground(systemUi, own, transient = true)
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)
        guard.onForeground(settings, own)

        // Notification shade, volume dialog and keyboard over Settings keep the request.
        guard.onForeground(systemUi, own, transient = true)
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)
        guard.onForeground(keyboard, own, transient = true)
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)
        guard.onForeground(settings, own)
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)

        // Leaving through a real window (Recents hosted by System UI, Home, another app) still ends it.
        guard.onForeground(systemUi, own, transient = false)
        assertNull(guard.requestedPermission)

        guard.startPermissionRequest(PermissionId.OVERLAY)
        guard.onForeground(settings, own)
        guard.onForeground(systemUi, own, transient = true)
        guard.onForeground("com.google.android.apps.nexuslauncher", own)
        assertNull(guard.requestedPermission)

        // Returning to Saidatela after entering the flow ends it even after a transient window.
        guard.startPermissionRequest(PermissionId.NOTIFICATIONS)
        guard.onForeground(settings, own)
        guard.onForeground(systemUi, own, transient = true)
        guard.onForeground(own, own)
        assertNull(guard.requestedPermission)
    }
}
