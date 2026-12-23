package com.saidatela.app.service

import kotlin.test.assertFalse
import kotlin.test.assertTrue
import org.junit.Test

class AppAccessibilityServiceTest {

    @Test
    fun `stale content event from a backgrounded blocked app is ignored`() {
        // BlockedActivity (window 10) has focus; TikTok's backgrounded window (window 7) emits a stale content event.
        assertFalse(
            AppAccessibilityService.shouldEnforceContentEvent(
                eventWindowId = 7,
                visibleAppWindowIds = setOf(10),
                packageName = "com.tiktok",
                foregroundPackage = "com.saidatela.app",
                visiblePackages = setOf("com.saidatela.app")
            )
        )
    }

    @Test
    fun `visible focused, reopened, multi-window and PiP content events still enforce`() {
        // Focused or rapidly reopened blocked app window.
        assertTrue(
            AppAccessibilityService.shouldEnforceContentEvent(
                eventWindowId = 12,
                visibleAppWindowIds = setOf(12),
                packageName = "com.tiktok",
                foregroundPackage = "com.tiktok",
                visiblePackages = setOf("com.tiktok")
            )
        )

        // Multi-window / PiP: BlockedActivity (10) is focused, but TikTok (12) is still a visible application window.
        assertTrue(
            AppAccessibilityService.shouldEnforceContentEvent(
                eventWindowId = 12,
                visibleAppWindowIds = setOf(10, 12),
                packageName = "com.tiktok",
                foregroundPackage = "com.saidatela.app",
                visiblePackages = setOf("com.saidatela.app", "com.tiktok")
            )
        )
    }

    @Test
    fun `undefined window id falls back to foreground and visible packages`() {
        assertFalse(
            AppAccessibilityService.shouldEnforceContentEvent(
                eventWindowId = -1,
                visibleAppWindowIds = setOf(10),
                packageName = "com.tiktok",
                foregroundPackage = "com.saidatela.app",
                visiblePackages = setOf("com.saidatela.app")
            )
        )
        assertTrue(
            AppAccessibilityService.shouldEnforceContentEvent(
                eventWindowId = -1,
                visibleAppWindowIds = setOf(10, 12),
                packageName = "com.tiktok",
                foregroundPackage = "com.saidatela.app",
                visiblePackages = setOf("com.saidatela.app", "com.tiktok")
            )
        )
    }

    @Test
    fun `unavailable or empty window list fails closed so it cannot bypass enforcement`() {
        assertTrue(
            AppAccessibilityService.shouldEnforceContentEvent(
                eventWindowId = 7,
                visibleAppWindowIds = null,
                packageName = "com.tiktok",
                foregroundPackage = "com.saidatela.app",
                visiblePackages = setOf("com.saidatela.app")
            )
        )
        assertTrue(
            AppAccessibilityService.shouldEnforceContentEvent(
                eventWindowId = 7,
                visibleAppWindowIds = emptySet(),
                packageName = "com.tiktok",
                foregroundPackage = "com.saidatela.app",
                visiblePackages = setOf("com.saidatela.app")
            )
        )
    }
}
