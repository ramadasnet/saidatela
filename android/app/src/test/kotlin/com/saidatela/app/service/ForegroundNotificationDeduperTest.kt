package net.ramadasnet.saidatela.service

import org.junit.Assert.assertEquals
import org.junit.Test

class ForegroundNotificationDeduperTest {
    @Test
    fun postsInitiallyWithPermissionDeniedAndAgainWhenPermissionOrProtectionChanges() {
        val deduper = ForegroundNotificationDeduper()
        val posted = mutableListOf<Pair<Boolean, Boolean>>()

        fun refresh(protectionActive: Boolean, notificationsEnabled: Boolean) {
            deduper.postIfChanged(protectionActive, notificationsEnabled) {
                posted.add(protectionActive to notificationsEnabled)
            }
        }

        repeat(2) { refresh(protectionActive = true, notificationsEnabled = false) }
        repeat(2) { refresh(protectionActive = true, notificationsEnabled = true) }
        repeat(2) { refresh(protectionActive = false, notificationsEnabled = true) }

        assertEquals(listOf(true to false, true to true, false to true), posted)
    }
}
