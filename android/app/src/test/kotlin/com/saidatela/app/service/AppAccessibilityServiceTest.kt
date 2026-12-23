package com.saidatela.app.service

import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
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

    private var now = 10_000L
    private var visible: Set<String>? = setOf("com.tiktok")
    private var trailing: Pair<Runnable, Long>? = null
    private val enforced = mutableListOf<Set<String>>()
    private val scans = WindowScanThrottle(
        throttleMillis = 400L,
        clock = { now },
        postAt = { runnable, at -> trailing = runnable to at; true },
        removeCallbacks = { trailing = null },
        scan = { visible },
        onEnforce = { enforced += it }
    )

    private fun runTrailing() {
        val (runnable, at) = trailing!!
        trailing = null
        now = at
        runnable.run()
    }

    @Test
    fun `a skipped scan does not enforce from the stale set but its trailing scan enforces`() {
        // The blocked app opens and is scanned; the shield and BlockedActivity then change the window list.
        scans.refresh()
        now += 150L
        visible = setOf("com.saidatela.app")
        scans.refresh(enforce = true)
        scans.refresh(enforce = true)
        assertTrue(enforced.isEmpty())

        // A blocked app that became visible within the throttle is enforced by the trailing scan.
        visible = setOf("com.saidatela.app", "com.tiktok")
        assertEquals(10_400L, trailing?.second)
        runTrailing()
        assertEquals(listOf<Set<String>>(setOf("com.saidatela.app", "com.tiktok")), enforced)
        assertNull(trailing)
    }

    @Test
    fun `a fresh scan enforces at once and a failed one does not`() {
        scans.refresh(enforce = true)
        assertEquals(listOf<Set<String>>(setOf("com.tiktok")), enforced)

        now += 400L
        visible = null
        scans.refresh(enforce = true)
        assertEquals(1, enforced.size)
    }

    @Test
    fun `a scan that does not enforce keeps the trailing scan of a skipped window change`() {
        scans.refresh()
        now += 100L
        scans.refresh(enforce = true)
        scans.refresh(force = true)
        assertTrue(enforced.isEmpty())
        runTrailing()
        assertEquals(1, enforced.size)

        // Stopping monitoring drops it.
        scans.refresh(enforce = true)
        scans.cancel()
        assertNull(trailing)
    }

    @Test
    fun `visible packages are enforced only while monitoring with the screen on`() {
        val packages = setOf("com.saidatela.app", "com.example.notes", "com.tiktok")
        fun toBlock(monitoring: Boolean = true, screenOn: Boolean = true, found: Set<String> = packages) =
            AppAccessibilityService.visiblePackageToBlock(found, monitoring, screenOn, "com.saidatela.app") { it != "com.example.notes" }

        assertEquals("com.tiktok", toBlock())
        assertNull(toBlock(monitoring = false))
        assertNull(toBlock(screenOn = false))
        assertNull(toBlock(found = setOf("com.saidatela.app", "com.example.notes")))
    }
}
