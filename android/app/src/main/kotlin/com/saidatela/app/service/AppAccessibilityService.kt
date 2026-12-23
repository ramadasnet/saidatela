package com.saidatela.app.service

import android.accessibilityservice.AccessibilityService
import android.content.SharedPreferences
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import kotlinx.coroutines.launch
import com.saidatela.app.AppGraph
import com.saidatela.app.data.model.DeviceEvent
import com.saidatela.app.domain.Decision
import com.saidatela.app.domain.PolicyInput
import com.saidatela.app.system.PermissionId
import com.saidatela.app.system.NextDns

/**
 * Observes window changes to learn the foreground package in real time, asks the EnforcementController for a
 * decision and bounces blocked apps to the home screen. Also guards the Settings screens that could disable
 * Saidatela.
 */
class AppAccessibilityService : AccessibilityService() {

    private val graph = AppGraph
    private var lastGuardCheckAt = 0L
    private var lastContentBlockCheckAt = 0L
    private var lastAllowedContentPackage: String? = null
    private var settingsWindowId = -1
    private var settingsActivity = ""
    private var pendingGuardPackage: String? = null
    private val handler = Handler(Looper.getMainLooper())
    private var guardCheckPending = false
    private var monitoring = false
    private val consentListener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> updateMonitoring() }
    private val windowScans = WindowScanThrottle(
        WINDOW_SCAN_THROTTLE_MILLIS,
        SystemClock::uptimeMillis,
        { runnable, at -> handler.postAtTime(runnable, at) },
        { runnable -> handler.removeCallbacks(runnable) },
        ::scanVisibleWindows,
        ::enforceVisiblePackages
    )
    private val trailingGuardCheck = Runnable {
        guardCheckPending = false
        val pkg = pendingGuardPackage ?: return@Runnable
        if (monitoring && graph.foreground.screenOn && graph.foreground.current.value == pkg) {
            inspectGuardedScreen(pkg, settingsActivity)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        graph.permissions.accessibilityDisclosure.registerOnSharedPreferenceChangeListener(consentListener)
        updateMonitoring()
    }

    private fun updateMonitoring() {
        if (!graph.permissions.accessibilityConsent) {
            stopMonitoring()
            return
        }
        if (monitoring) return
        monitoring = true
        graph.foreground.accessibilityConnected = true
        graph.enforcement.homeAction = { performGlobalAction(GLOBAL_ACTION_HOME) }
        graph.enforcement.dismissPictureInPictureAction = { packageName -> dismissPictureInPicture(packageName) }
        windowScans.refresh(force = true)
        Log.i(TAG, "Accessibility monitoring started")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (!monitoring || event == null) return
        if (event.eventType == AccessibilityEvent.TYPE_WINDOWS_CHANGED) {
            windowScans.refresh(enforce = true)
            return
        }
        val packageName = event.packageName?.toString() ?: return

        when (event.eventType) {
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED -> {
                // Enforce blocked packages BEFORE any synchronous Binder IPC (windowType / scanVisibleWindows) so
                // the overlay shield and BlockedActivity attach with zero IPC delay.
                if (graph.foreground.screenOn && packageName != this.packageName && graph.enforcement.evaluate(packageName) is Decision.Block) {
                    graph.foreground.update(packageName, transient = false)
                    graph.enforcement.onForeground(packageName)
                    windowScans.refresh()
                    return
                }
                windowScans.refresh(force = true)
                graph.foreground.update(packageName, ForegroundTracker.isTransientWindow(windowType(event.windowId), packageName))
                if (!graph.foreground.screenOn) return
                val decision = graph.enforcement.onForeground(packageName)
                if (packageName == this.packageName) return
                if (decision is Decision.Allow && graph.settingsGuard.isGuardedPackage(packageName)) {
                    guardSettings(packageName, event, force = true)
                }
            }
            AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED -> {
                windowScans.refresh()
                if (packageName == this.packageName || !graph.foreground.screenOn) return
                if (graph.enforcement.activeBlock.value?.packageName == packageName) {
                    if (shouldEnforceContentEvent(
                            eventWindowId = event.windowId,
                            visibleAppWindowIds = visibleApplicationWindowIds(),
                            packageName = packageName,
                            foregroundPackage = graph.foreground.current.value,
                            visiblePackages = graph.foreground.visible.value
                        )
                    ) {
                        graph.enforcement.onForeground(packageName)
                    }
                    return
                }
                val now = SystemClock.uptimeMillis()
                if (packageName != lastAllowedContentPackage || now - lastContentBlockCheckAt >= CONTENT_BLOCK_CHECK_MILLIS) {
                    lastContentBlockCheckAt = now
                    if (graph.enforcement.evaluate(packageName) is Decision.Block) {
                        lastAllowedContentPackage = null
                        if (shouldEnforceContentEvent(
                                eventWindowId = event.windowId,
                                visibleAppWindowIds = visibleApplicationWindowIds(),
                                packageName = packageName,
                                foregroundPackage = graph.foreground.current.value,
                                visiblePackages = graph.foreground.visible.value
                            )
                        ) {
                            graph.enforcement.onForeground(packageName)
                            return
                        }
                    } else {
                        lastAllowedContentPackage = packageName
                    }
                }
                if (graph.foreground.current.value == packageName && graph.settingsGuard.isGuardedPackage(packageName)) {
                    guardSettings(packageName, event, force = false)
                }
            }
        }
    }

    override fun onInterrupt() {
        // Nothing to interrupt: the service does not produce feedback.
    }

    private fun stopMonitoring() {
        if (!monitoring) return
        monitoring = false
        graph.foreground.accessibilityConnected = false
        graph.foreground.update(null)
        graph.foreground.updateVisible(emptySet())
        windowScans.cancel()
        handler.removeCallbacks(trailingGuardCheck)
        guardCheckPending = false
        pendingGuardPackage = null
        graph.enforcement.homeAction = null
        graph.enforcement.dismissPictureInPictureAction = null
    }

    override fun onDestroy() {
        graph.permissions.accessibilityDisclosure.unregisterOnSharedPreferenceChangeListener(consentListener)
        val wasMonitoring = monitoring
        stopMonitoring()
        if (wasMonitoring && graph.secureStore.isPaired && !graph.permissions.isAccessibilityEnabled()) {
            graph.scope.launch {
                try {
                    graph.events.record(DeviceEvent.PROTECTION_DISABLED, mapOf("method" to "accessibility_disabled", "reactivateAt" to null), force = true)
                    graph.notifications.showProtectionIncomplete()
                    graph.enforcement.refreshPermissions()
                } catch (ignored: Exception) {
                }
            }
        }
        super.onDestroy()
    }

    /**
     * Publishes the packages of every visible application window (requires flagRetrieveInteractiveWindows,
     * already set). On phones this is usually just the foreground app; on multi-window devices (split screen,
     * picture-in-picture, Googlebook desktop windowing) it also covers apps that stay visible without focus, so
     * enforcement and usage counting cannot be bypassed by leaving a window open next to another app.
     * Returns the packages found, or null when the window list is unavailable. Call it through [windowScans].
     */
    private fun scanVisibleWindows(): Set<String>? {
        val packages = try {
            windows
                ?.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
                ?.mapNotNull { it.root?.packageName?.toString() }
                ?.toSet()
        } catch (error: Exception) {
            null
        }
        if (packages != null) graph.foreground.updateVisible(packages)
        return packages
    }

    /** Blocks the first blocked package among freshly scanned visible windows. */
    private fun enforceVisiblePackages(packages: Set<String>) {
        val blocked = visiblePackageToBlock(packages, monitoring, graph.foreground.screenOn, packageName) { graph.enforcement.evaluate(it) is Decision.Block }
        if (blocked != null) graph.enforcement.onForeground(blocked)
    }

    /** IDs of currently visible application windows, or null when the window list is unavailable. */
    private fun visibleApplicationWindowIds(): Set<Int>? = try {
        windows
            ?.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
            ?.map { it.id }
            ?.toSet()
    } catch (error: Exception) {
        null
    }

    /** Type of the window with `windowId` (AccessibilityWindowInfo.TYPE_*), null when it is not in the window list. */
    private fun windowType(windowId: Int): Int? = try {
        windows?.firstOrNull { it.id == windowId }?.type
    } catch (error: Exception) {
        null
    }

    /**
     * Asks the picture-in-picture window of a blocked package to dismiss itself: PiP floats above every activity, so
     * the Home action and the blocked screen alone cannot stop its video. Best effort, the app must honor the action.
     */
    private fun dismissPictureInPicture(packageName: String): Boolean {
        var dismissed = false
        try {
            for (window in windows.orEmpty()) {
                if (!window.isInPictureInPictureMode) continue
                val root = window.root ?: continue
                if (root.packageName?.toString() == packageName && root.performAction(AccessibilityNodeInfo.ACTION_DISMISS)) dismissed = true
            }
        } catch (error: Exception) {
            Log.d(TAG, "Could not dismiss picture-in-picture: ${error.message}")
        }
        return dismissed
    }

    /** Bounces protected Settings screens (device admin, app info, accessibility toggle) while protection is active. */
    private fun guardSettings(packageName: String, event: AccessibilityEvent, force: Boolean) {
        if (!graph.enforcement.shouldGuardSettings()) return
        if (settingsWindowId != event.windowId) {
            settingsWindowId = event.windowId
            settingsActivity = ""
        }
        val className = event.className?.toString().orEmpty()
        if (force && SettingsGuard.isGuardedActivityClass(packageName, className)) settingsActivity = className
        val now = SystemClock.uptimeMillis()
        if (!force && now - lastGuardCheckAt < GUARD_THROTTLE_MILLIS) {
            pendingGuardPackage = packageName
            if (!guardCheckPending) {
                guardCheckPending = handler.postAtTime(trailingGuardCheck, lastGuardCheckAt + GUARD_THROTTLE_MILLIS)
            }
            return
        }
        if (guardCheckPending) {
            handler.removeCallbacks(trailingGuardCheck)
            guardCheckPending = false
        }
        pendingGuardPackage = null
        lastGuardCheckAt = now
        inspectGuardedScreen(packageName, settingsActivity.ifEmpty { className })
    }

    private fun inspectGuardedScreen(packageName: String, activityClass: String) {
        if (!graph.enforcement.shouldGuardSettings()) return
        val root = try {
            rootInActiveWindow
        } catch (error: Exception) {
            null
        }
        try {
            val permission = graph.settingsGuard.requestedPermission
            val dnsCode = NextDns.enabledCode(graph.stateStore.current?.config?.nextDns)
            val onboarding = graph.enforcement.isOnboarding
            if (graph.settingsGuard.isProtectedScreen(
                    packageName,
                    activityClass,
                    root,
                    onboarding = onboarding,
                    settingsBlocked = permission != null && graph.enforcement.evaluate(packageName, allowPermissionFlow = false) is Decision.Block,
                    adminActive = permission == PermissionId.DEVICE_ADMIN && graph.permissions.isDeviceAdminActive(),
                    protectPrivateDns = dnsCode != null && !onboarding && packageName in PolicyInput.DEFAULT_SETTINGS_PACKAGES &&
                        NextDns.matchesActiveOrConfigured(this, dnsCode)
                )) {
                Log.i(TAG, "Protected screen detected in $packageName, bouncing to home")
                graph.settingsGuard.finishPermissionRequest()
                performGlobalAction(GLOBAL_ACTION_BACK)
                graph.enforcement.blockProtectedScreen(packageName)
            }
        } finally {
            if (Build.VERSION.SDK_INT < 34) {
                @Suppress("DEPRECATION")
                root?.recycle()
            }
        }
    }

    companion object {
        private const val TAG = "AppAccessibility"
        private const val GUARD_THROTTLE_MILLIS = 150L
        private const val WINDOW_SCAN_THROTTLE_MILLIS = 400L
        private const val CONTENT_BLOCK_CHECK_MILLIS = 250L

        /** First of the freshly scanned `packages` to block, null when there is none, monitoring stopped or the screen is off. */
        internal fun visiblePackageToBlock(
            packages: Set<String>,
            monitoring: Boolean,
            screenOn: Boolean,
            ownPackage: String,
            isBlocked: (String) -> Boolean
        ): String? = if (monitoring && screenOn) packages.firstOrNull { it != ownPackage && isBlocked(it) } else null

        /**
         * Decides whether a TYPE_WINDOW_CONTENT_CHANGED event should trigger block enforcement.
         *
         * Stale queued events from a backgrounded blocked app arrive after BlockedActivity takes focus; their window
         * ID is no longer in `visibleAppWindowIds`, so ignoring them avoids re-attaching the touch shield and sending
         * HOME over BlockedActivity. Visible multi-window/PiP windows and rapidly reopened windows stay in
         * `visibleAppWindowIds` and still enforce.
         *
         * When the window list is unavailable (null) or reports no application windows (empty), we fail closed and
         * allow enforcement so a transient or OEM-broken window list cannot become a bypass.
         */
        internal fun shouldEnforceContentEvent(
            eventWindowId: Int,
            visibleAppWindowIds: Set<Int>?,
            packageName: String,
            foregroundPackage: String?,
            visiblePackages: Set<String>
        ): Boolean {
            if (visibleAppWindowIds.isNullOrEmpty()) return true
            if (eventWindowId >= 0) return eventWindowId in visibleAppWindowIds
            return packageName == foregroundPackage || packageName in visiblePackages
        }
    }
}

/**
 * Throttles window scans on frequent events (content and window list changes). A throttled call schedules a trailing
 * scan so the final change is never dropped, e.g. an unfocused window closed while nothing else changes. `onEnforce`
 * only ever gets the result of a scan that just ran, never an older set.
 */
internal class WindowScanThrottle(
    private val throttleMillis: Long,
    private val clock: () -> Long,
    private val postAt: (Runnable, Long) -> Boolean,
    private val removeCallbacks: (Runnable) -> Unit,
    private val scan: () -> Set<String>?,
    private val onEnforce: (Set<String>) -> Unit
) {
    private var lastScanAt = 0L
    private var pending = false
    private val trailing = Runnable {
        pending = false
        refresh(force = true, enforce = true)
    }

    /** Scans now, or schedules the trailing scan when throttled. `enforce` hands a successful scan to `onEnforce`. */
    fun refresh(force: Boolean = false, enforce: Boolean = false) {
        val now = clock()
        if (!force && now - lastScanAt < throttleMillis) {
            if (!pending) pending = postAt(trailing, lastScanAt + throttleMillis)
            return
        }
        lastScanAt = now
        val packages = scan() ?: return
        // A scan that does not enforce must leave the trailing one scheduled: it may stand for a skipped window change.
        if (!enforce) return
        cancel()
        onEnforce(packages)
    }

    /** Drops the pending trailing scan. */
    fun cancel() {
        if (pending) removeCallbacks(trailing)
        pending = false
    }
}
