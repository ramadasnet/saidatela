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
    fun `a guardian revocation wins over the stored version`() {
        assertEquals(AccessibilityConsent.REVOKED, accessibilityConsentState(1, revokedByGuardian = true))
        assertEquals(AccessibilityConsent.REVOKED, accessibilityConsentState(0, revokedByGuardian = true))
        assertEquals(AccessibilityConsent.ACCEPTED, accessibilityConsentState(1, revokedByGuardian = false))
        assertEquals(AccessibilityConsent.MISSING, accessibilityConsentState(0, revokedByGuardian = false))
        assertEquals(AccessibilityConsent.MISSING, accessibilityConsentState(2, revokedByGuardian = false))
    }

    @Test
    fun `only the guardian area can give a revoked consent again`() {
        val revoked = AccessibilityConsent.REVOKED
        assertEquals(revoked, accessibilityConsentAfterResponse(revoked, agreed = true, byGuardian = false))
        assertEquals(revoked, accessibilityConsentAfterResponse(revoked, agreed = false, byGuardian = false))
        assertEquals(revoked, accessibilityConsentAfterResponse(revoked, agreed = false, byGuardian = true))
        assertEquals(AccessibilityConsent.ACCEPTED, accessibilityConsentAfterResponse(revoked, agreed = true, byGuardian = true))
    }

    @Test
    fun `missing or outdated consent can still be given from the repair flow`() {
        val missing = AccessibilityConsent.MISSING
        assertEquals(AccessibilityConsent.ACCEPTED, accessibilityConsentAfterResponse(missing, agreed = true, byGuardian = false))
        assertEquals(missing, accessibilityConsentAfterResponse(missing, agreed = false, byGuardian = false))
        assertEquals(missing, accessibilityConsentAfterResponse(AccessibilityConsent.ACCEPTED, agreed = false, byGuardian = true))
    }

    @Test
    fun `revoked accessibility consent is not a repair gap`() {
        val accessibility = listOf(PermissionStatus(PermissionId.ACCESSIBILITY, 0, 0, granted = false, kind = PermissionKind.SETTINGS))

        val revoked = PermissionHealth.from(accessibility, accessibilityEnabled = true, accessibilityConsent = AccessibilityConsent.REVOKED)
        assertFalse(revoked.missingAccessibilityConsent)
        assertFalse(revoked.needsRepair)
        assertTrue(revoked.accessibilityRevoked)

        val missing = PermissionHealth.from(accessibility, accessibilityEnabled = true, accessibilityConsent = AccessibilityConsent.MISSING)
        assertTrue(missing.missingAccessibilityConsent)
        assertTrue(missing.needsRepair)
        assertFalse(missing.accessibilityRevoked)

        // After a guardian gives consent again, the revocation is gone and a disabled service is not a repair gap.
        val regranted = PermissionHealth.from(accessibility, accessibilityEnabled = false, accessibilityConsent = AccessibilityConsent.ACCEPTED)
        assertFalse(regranted.needsRepair)
        assertFalse(regranted.accessibilityRevoked)
    }

    @Test
    fun `usage access, overlay and device admin are required`() {
        assertEquals(listOf("usage_access", "overlay", "device_admin"), PermissionId.entries.filter { it.required }.map { it.wireId })
    }

    @Test
    fun `wire ids match the server contract`() {
        assertEquals(
            listOf("usage_access", "accessibility", "overlay", "device_admin", "notifications", "location", "background_location", "battery"),
            PermissionId.entries.map { it.wireId }
        )
    }
}
