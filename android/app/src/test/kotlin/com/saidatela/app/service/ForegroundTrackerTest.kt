package com.saidatela.app.service

import android.view.accessibility.AccessibilityWindowInfo
import com.saidatela.app.domain.ForegroundAppUsage
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.junit.Test

class ForegroundTrackerTest {

    @Test
    fun `overlay window types are transient while app windows are not`() {
        assertTrue(ForegroundTracker.isTransientWindow(AccessibilityWindowInfo.TYPE_SYSTEM, SYSTEM_UI))
        assertTrue(ForegroundTracker.isTransientWindow(AccessibilityWindowInfo.TYPE_INPUT_METHOD, "com.google.android.inputmethod.latin"))
        assertTrue(ForegroundTracker.isTransientWindow(AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY, "com.example.reader"))
        assertTrue(ForegroundTracker.isTransientWindow(AccessibilityWindowInfo.TYPE_SPLIT_SCREEN_DIVIDER, SYSTEM_UI))
        // Recents hosted by System UI and the launcher are activities: real foreground changes.
        assertFalse(ForegroundTracker.isTransientWindow(AccessibilityWindowInfo.TYPE_APPLICATION, SYSTEM_UI))
        assertFalse(ForegroundTracker.isTransientWindow(AccessibilityWindowInfo.TYPE_APPLICATION, "com.google.android.apps.nexuslauncher"))
        // Unknown window: only System UI is assumed to be an overlay.
        assertTrue(ForegroundTracker.isTransientWindow(null, SYSTEM_UI))
        assertFalse(ForegroundTracker.isTransientWindow(null, "com.android.settings"))
    }

    @Test
    fun `transient flag follows the current package`() {
        val tracker = ForegroundTracker()
        tracker.update("com.android.settings")
        assertFalse(tracker.isTransient("com.android.settings"))

        tracker.update(SYSTEM_UI, transient = true)
        assertEquals(SYSTEM_UI, tracker.current.value)
        assertTrue(tracker.isTransient(SYSTEM_UI))
        assertFalse(tracker.isTransient("com.android.settings"))
        assertFalse(tracker.isTransient(null))

        tracker.update("com.android.settings")
        assertFalse(tracker.isTransient(SYSTEM_UI))
        tracker.update(SYSTEM_UI)
        assertFalse(tracker.isTransient(SYSTEM_UI))
        tracker.update(null, transient = true)
        assertFalse(tracker.isTransient(null))
    }

    @Test
    fun `visible focused app keeps its usage session under an overlay`() {
        val tracker = ForegroundTracker()
        val usage = ForegroundAppUsage()
        val app = "com.example.reader"
        tracker.update(app)
        tracker.updateVisible(setOf(app))
        for (now in 0L..299_000L step 1_000) {
            assertNull(usage.sample(tracker.usagePackage(), now, generation = tracker.focusGeneration))
        }

        tracker.update(SYSTEM_UI, transient = true)
        assertNull(usage.sample(tracker.usagePackage(), 300_000, generation = tracker.focusGeneration))
        assertEquals(app, usage.sample(tracker.usagePackage(), 301_000, generation = tracker.focusGeneration))
        assertEquals(mapOf(app to 301_000L), usage.totalsMillis())

        tracker.updateVisible(setOf("com.example.other"))
        assertNull(tracker.usagePackage())
        tracker.update("com.example.other")
        assertEquals("com.example.other", tracker.usagePackage())
    }

    companion object {
        private const val SYSTEM_UI = "com.android.systemui"
    }
}
