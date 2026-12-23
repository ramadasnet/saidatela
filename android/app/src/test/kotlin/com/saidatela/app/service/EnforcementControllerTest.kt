package com.saidatela.app.service

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import com.saidatela.app.data.model.Allowance
import com.saidatela.app.data.model.AppPolicy
import com.saidatela.app.data.model.DeviceConfig
import com.saidatela.app.data.model.DeviceState
import com.saidatela.app.data.model.LocationSchedule
import com.saidatela.app.data.model.NextDnsConfig
import com.saidatela.app.data.model.ProtectionState
import com.saidatela.app.data.model.SystemPolicy
import com.saidatela.app.data.model.TimeWindow
import com.saidatela.app.data.store.InMemoryDataStore
import com.saidatela.app.data.store.StateStore
import com.saidatela.app.data.store.UsageStore
import com.saidatela.app.domain.BlockReason
import com.saidatela.app.domain.Decision
import com.saidatela.app.domain.LocationFix
import com.saidatela.app.domain.PolicyEngine
import com.saidatela.app.domain.TimeRules
import com.saidatela.app.system.PermissionId
import com.saidatela.app.system.AccessibilityConsent
import com.saidatela.app.system.PermissionHealth
import com.saidatela.app.system.PermissionKind
import com.saidatela.app.system.PermissionStatus
import org.junit.Test

/**
 * Active block lifecycle: the block must end when an allowed app comes to the foreground (so usage counting
 * continues after any block event) while the launcher and the block screen itself keep it up.
 */
class EnforcementControllerTest {

    private class FakeHost(override val ownPackage: String = OWN) : EnforcementHost {
        val shownBlocks = mutableListOf<BlockReason>()
        val shownGenerations = mutableListOf<Long>()
        val clearedGenerations = mutableListOf<Long>()
        var shieldShows = 0
        var shieldDismissals = 0
        var shieldActive = false
        var shieldGeneration = 0L
        var pendingLaunchGeneration: Long? = null
        var missingRequired = false
        var accessibilityEnabled = false
        var accessibilityConsent = AccessibilityConsent.MISSING
        var reportedPermissions: () -> List<PermissionStatus> = { emptyList() }

        override fun showBlockShield(generation: Long) {
            shieldShows++
            if (generation >= shieldGeneration) {
                shieldGeneration = generation
                shieldActive = true
            }
        }

        override fun showBlockScreen(packageName: String, reason: BlockReason, afterHome: Boolean, generation: Long) {
            shownBlocks += reason
            shownGenerations += generation
            if (generation >= shieldGeneration) {
                shieldGeneration = generation
                shieldActive = true
                pendingLaunchGeneration = generation
            }
        }

        override fun dismissBlockShield(generation: Long) {
            shieldDismissals++
            if (generation >= shieldGeneration) {
                shieldActive = false
            }
        }

        override fun clearBlock(generation: Long) {
            clearedGenerations += generation
            if (generation >= shieldGeneration) {
                pendingLaunchGeneration = null
                shieldActive = false
            }
        }

        override fun launcherPackages(): Set<String> = setOf(LAUNCHER)
        override fun permissionHealth(): PermissionHealth =
            PermissionHealth.from(reportedPermissions(), accessibilityEnabled, accessibilityConsent).let { it.copy(missingRequired = it.missingRequired || missingRequired) }
    }

    private val dataStore = InMemoryDataStore()
    private val stateStore = StateStore(dataStore, CoroutineScope(Dispatchers.Unconfined))
    private val usage = UsageSession(UsageStore(dataStore), stateStore)
    private val host = FakeHost()
    private var requestedPermission: PermissionId? = null
    private val controller = EnforcementController(host, PolicyEngine(), stateStore, usage, requestedPermission = { requestedPermission })

    /** Protection active, 2 h left, TikTok blocked, a full day window so the wall clock never breaks the test. */
    private fun state(protectionActive: Boolean = true, settingsBlocked: Boolean = false): DeviceState = DeviceState(
        timezone = "Europe/Berlin",
        protection = ProtectionState(active = protectionActive),
        allowance = Allowance(date = TimeRules.formatDate(TimeRules.now("Europe/Berlin").toLocalDate()), dailyLimitSeconds = 7200, remainingSeconds = 7200),
        window = TimeWindow("00:00", "24:00"),
        config = DeviceConfig(apps = listOf(AppPolicy("com.tiktok", AppPolicy.BLOCK)), system = SystemPolicy(settingsBlocked = settingsBlocked))
    )

    private suspend fun publish(state: DeviceState) {
        stateStore.save(state)
        stateStore.state.first { it == state }
    }

    @Test
    fun `a block ends when an allowed app takes the foreground`() = runBlocking<Unit> {
        publish(state())

        controller.onForeground("com.tiktok")
        assertNotNull(controller.activeBlock.value)
        assertEquals(listOf(BlockReason.APP_BLOCKED), host.shownBlocks)

        // The home action lands on the launcher and the block screen is our own package: both keep the block.
        controller.onForeground(LAUNCHER)
        assertNotNull(controller.activeBlock.value)
        controller.onForeground(OWN)
        assertNotNull(controller.activeBlock.value)

        // An allowed app in front lifts the block; its usage must count (MonitorService keys counting off this).
        val decision = controller.onForeground("com.example.notes")
        assertEquals(Decision.Allow(countsUsage = true), decision)
        assertNull(controller.activeBlock.value)
    }

    @Test
    fun `a usable location fix dismisses the block screen without relaunching the app`() = runBlocking {
        val base = state()
        val days = listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")
        val rule = LocationSchedule("geo", "Guitar", days, "00:00", "24:00", 52.5, 13.4, 150)
        publish(base.copy(config = base.config.copy(locationSchedules = listOf(rule))))
        var fix: LocationFix? = null
        val enforcement = EnforcementController(host, PolicyEngine(), stateStore, usage, locationFix = { fix })

        assertEquals(Decision.Block(BlockReason.SCHEDULE), enforcement.onForeground("com.example.notes"))
        enforcement.onForegroundTick(OWN)
        assertNotNull(enforcement.activeBlock.value)

        fix = LocationFix(52.5, 13.4, 10.0, TimeRules.now(base.timezone).toInstant())
        assertEquals(Decision.Allow(countsUsage = false), enforcement.onForegroundTick(OWN))
        assertNull(enforcement.activeBlock.value)
    }

    @Test
    fun `the block is lifted when its reason no longer applies`() = runBlocking {
        publish(state())

        controller.onForeground("com.tiktok")
        assertNotNull(controller.activeBlock.value)

        // The parent pauses protection while the block is showing.
        publish(state(protectionActive = false))
        controller.refreshActiveBlock()

        assertNull(controller.activeBlock.value)
    }

    @Test
    fun `a missing required permission blocks every app except the exempt ones`() = runBlocking<Unit> {
        host.missingRequired = true
        publish(state())
        controller.refreshPermissions()

        assertEquals(Decision.Block(BlockReason.PROTECTION_INCOMPLETE), controller.onForeground("com.example.notes"))
        assertEquals(Decision.Allow(countsUsage = false), controller.onForeground(LAUNCHER))
        assertEquals(Decision.Allow(countsUsage = false), controller.onForeground(OWN))

        host.missingRequired = false
        controller.refreshPermissions()
        assertEquals(Decision.Allow(countsUsage = true), controller.onForeground("com.example.notes"))
    }

    @Test
    fun `admin removal blocks immediately even while the permission query still reports it active`() = runBlocking<Unit> {
        publish(state())
        host.reportedPermissions = {
            listOf(PermissionStatus(PermissionId.DEVICE_ADMIN, 0, 0, granted = true, kind = PermissionKind.SETTINGS))
        }
        val notes = "com.example.notes"
        assertFalse(controller.refreshPermissions())
        assertEquals(Decision.Allow(countsUsage = true), controller.evaluate(notes))

        controller.setDeviceAdminRemoved(true)
        assertEquals(Decision.Block(BlockReason.PROTECTION_INCOMPLETE), controller.onForeground(notes))
        assertTrue(controller.refreshPermissions())
        assertEquals(Decision.Block(BlockReason.PROTECTION_INCOMPLETE), controller.evaluate(notes))
        assertEquals(Decision.Allow(countsUsage = true), controller.evaluate(SETTINGS))

        controller.refreshPermissions()
        controller.setDeviceAdminRemoved(false)
        controller.refreshActiveBlock()
        assertFalse(controller.permissionRepairNeeded)
        assertNull(controller.activeBlock.value)
        assertEquals(Decision.Allow(countsUsage = true), controller.evaluate(notes))
    }

    @Test
    fun `enabling NextDNS does not require permission repair or block otherwise allowed apps`() = runBlocking<Unit> {
        val base = state()
        val enabled = base.copy(config = base.config.copy(nextDns = NextDnsConfig(enabled = true, code = "abc123")))

        publish(enabled)
        assertFalse(controller.refreshPermissions())
        assertEquals(Decision.Allow(countsUsage = true), controller.evaluate("com.example.notes"))
        publish(base)
        assertFalse(controller.refreshPermissions())
    }

    @Test
    fun `enabled accessibility without consent prompts for repair without blocking otherwise allowed apps`() = runBlocking<Unit> {
        publish(state(settingsBlocked = true))
        var consent = false
        host.reportedPermissions = {
            listOf(PermissionStatus(PermissionId.ACCESSIBILITY, 0, 0, granted = host.accessibilityEnabled && consent, kind = PermissionKind.SETTINGS))
        }

        assertFalse(controller.refreshPermissions())
        host.accessibilityEnabled = true
        assertTrue(controller.refreshPermissions())
        assertEquals(Decision.Allow(countsUsage = true), controller.evaluate("com.example.notes"))
        assertEquals(Decision.Block(BlockReason.APP_BLOCKED), controller.evaluate("com.tiktok"))
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), controller.evaluate(SETTINGS))
        consent = true
        assertFalse(controller.refreshPermissions())
    }

    @Test
    fun `guardian revoked accessibility consent does not prompt for repair until a guardian gives it again`() = runBlocking<Unit> {
        publish(state())
        host.reportedPermissions = {
            listOf(PermissionStatus(PermissionId.ACCESSIBILITY, 0, 0, granted = host.accessibilityEnabled && host.accessibilityConsent == AccessibilityConsent.ACCEPTED, kind = PermissionKind.SETTINGS))
        }
        host.accessibilityEnabled = true

        host.accessibilityConsent = AccessibilityConsent.REVOKED
        assertFalse(controller.refreshPermissions())
        assertFalse(controller.permissionRepairNeeded)

        host.accessibilityConsent = AccessibilityConsent.ACCEPTED
        assertFalse(controller.refreshPermissions())

        // A missing or outdated consent (not revoked) still asks for repair.
        host.accessibilityConsent = AccessibilityConsent.MISSING
        assertTrue(controller.refreshPermissions())
    }

    @Test
    fun `a permission request allows only its system package through the rules`() = runBlocking<Unit> {
        stateStore.setOnboardingStep(StateStore.STEP_DONE)
        stateStore.onboardingStep.first { it == StateStore.STEP_DONE }
        publish(state(settingsBlocked = true))
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), controller.evaluate(SETTINGS))
        assertTrue(controller.shouldGuardSettings())

        requestedPermission = PermissionId.USAGE_ACCESS
        assertEquals(Decision.Allow(countsUsage = false), controller.evaluate(SETTINGS))
        assertEquals(Decision.Block(BlockReason.APP_BLOCKED), controller.evaluate("com.tiktok"))
        assertTrue(controller.shouldGuardSettings())

        requestedPermission = null
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), controller.evaluate(SETTINGS))
        assertTrue(controller.shouldGuardSettings())
    }

    @Test
    fun `initial setup does not bypass enforcement without a permission request`() = runBlocking<Unit> {
        stateStore.setOnboardingStep(StateStore.STEP_PERMISSIONS)
        stateStore.onboardingStep.first { it == StateStore.STEP_PERMISSIONS }
        publish(state(settingsBlocked = true))

        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), controller.onForeground(SETTINGS))
        assertEquals(Decision.Block(BlockReason.APP_BLOCKED), controller.onForeground("com.tiktok"))
        assertTrue(controller.shouldGuardSettings())

        stateStore.setOnboardingStep(StateStore.STEP_DONE)
        stateStore.onboardingStep.first { it == StateStore.STEP_DONE }
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), controller.onForeground(SETTINGS))
        assertTrue(controller.shouldGuardSettings())
    }

    @Test
    fun `rapid repeated launches of a blocked app cannot starve the block screen`() = runBlocking<Unit> {
        var now = 10_000L
        var homeCalls = 0
        val enforcement = EnforcementController(host, PolicyEngine(), stateStore, usage, clock = { now })
        enforcement.homeAction = { homeCalls++; true }
        publish(state())

        enforcement.onForeground("com.tiktok")
        assertEquals(1, host.shownBlocks.size)
        assertEquals(1, host.shieldShows)
        assertEquals(1, homeCalls)

        // Same-frame duplicate event coalesces activity launch and home IPC, but still attaches the touch shield and does not slide the window.
        now += 50L
        enforcement.onForeground("com.tiktok")
        assertEquals(1, host.shownBlocks.size)
        assertEquals(2, host.shieldShows)
        assertEquals(1, homeCalls)

        // 60ms later (110ms total since last show): the block screen must be shown again immediately.
        now += 60L
        enforcement.onForeground("com.tiktok")
        assertEquals(2, host.shownBlocks.size)
        assertEquals(2, homeCalls)

        // Losing focus on BlockedActivity clears relaunch coalescing immediately so even a 20ms reopen relaunches it.
        enforcement.onBlockScreenPaused(enforcement.activeBlock.value!!.generation)
        now += 20L
        enforcement.onForeground("com.tiktok")
        assertEquals(3, host.shownBlocks.size)
        assertEquals(3, homeCalls)

        // Gaining focus on the block screen dismisses the transient overlay shield.
        val before = host.shieldDismissals
        val currentGeneration = enforcement.activeBlock.value!!.generation
        enforcement.onBlockScreenResumed(currentGeneration)
        assertEquals(before + 1, host.shieldDismissals)
        assertFalse(host.shieldActive)

        // Leaving the block screen while a block is still active attaches a preemptive transition shield to cover the
        // window-transition gap, and landing on the launcher dismisses it once the relaunch window has passed.
        enforcement.onBlockScreenPaused(currentGeneration, shieldTransition = true)
        assertTrue(host.shieldActive)
        now += 150L
        enforcement.onForeground(LAUNCHER)
        assertFalse(host.shieldActive)
    }

    @Test
    fun `clearing a block cancels a pending launch separately from block screen focus`() = runBlocking<Unit> {
        publish(state())

        controller.onForeground("com.tiktok")
        val generation = controller.activeBlock.value!!.generation
        assertTrue(host.shieldActive)
        assertEquals(generation, host.pendingLaunchGeneration)

        // Focus acknowledgement dismisses the shield without cancelling the launch path.
        controller.onBlockScreenResumed(generation)
        assertFalse(host.shieldActive)
        assertEquals(generation, host.pendingLaunchGeneration)
        assertTrue(host.clearedGenerations.isEmpty())

        // Clearing the active block cancels any pending launch and removes the shield.
        controller.clearActiveBlock()
        assertNull(controller.activeBlock.value)
        assertNull(host.pendingLaunchGeneration)
        assertFalse(host.shieldActive)
        assertEquals(listOf(generation), host.clearedGenerations)
    }

    @Test
    fun `stale block screen acknowledgement does not dismiss a newer shield while a current one does`() = runBlocking<Unit> {
        var now = 10_000L
        val enforcement = EnforcementController(host, PolicyEngine(), stateStore, usage, clock = { now })
        publish(state())

        enforcement.onForeground("com.tiktok")
        val firstGen = enforcement.activeBlock.value!!.generation
        assertTrue(host.shieldActive)

        // Coalesced duplicate within the debounce window keeps the same generation so focus still dismisses the shield.
        now += 50L
        enforcement.onForeground("com.tiktok")
        assertEquals(firstGen, enforcement.activeBlock.value!!.generation)

        // A new block launch advances the generation and re-attaches the shield.
        now += 150L
        enforcement.onForeground("com.tiktok")
        val secondGen = enforcement.activeBlock.value!!.generation
        assertTrue(secondGen > firstGen)
        assertTrue(host.shieldActive)

        // Stale focus callback for the first block is ignored.
        val dismissalsBefore = host.shieldDismissals
        enforcement.onBlockScreenResumed(firstGen)
        assertEquals(dismissalsBefore, host.shieldDismissals)
        assertTrue(host.shieldActive)

        // Current focus callback for the second block dismisses the shield.
        enforcement.onBlockScreenResumed(secondGen)
        assertEquals(dismissalsBefore + 1, host.shieldDismissals)
        assertFalse(host.shieldActive)
    }

    /** Blocks TikTok and brings its block screen to the front: the launch shield is gone, a transition shield may follow. */
    private fun showBlockScreen(enforcement: EnforcementController): Long {
        enforcement.onForeground("com.tiktok")
        val generation = enforcement.activeBlock.value!!.generation
        enforcement.onForeground(OWN)
        enforcement.onBlockScreenResumed(generation)
        assertFalse(host.shieldActive)
        return generation
    }

    @Test
    fun `leaving the block screen attaches one transition shield per visit`() = runBlocking<Unit> {
        var now = 10_000L
        val enforcement = EnforcementController(host, PolicyEngine(), stateStore, usage, clock = { now })
        publish(state())
        val generation = showBlockScreen(enforcement)

        // Focus loss alone (shade, keyboard picker, power menu) leaves the block screen usable.
        enforcement.onBlockScreenPaused(generation)
        assertFalse(host.shieldActive)

        enforcement.onBlockScreenPaused(generation, shieldTransition = true)
        assertTrue(host.shieldActive)
        val shows = host.shieldShows

        // The launcher dismisses it and a second callback of the same visit does not bring it back.
        now += 150L
        enforcement.onForeground(LAUNCHER)
        assertFalse(host.shieldActive)
        enforcement.onForeground(OWN)
        enforcement.onBlockScreenPaused(generation, shieldTransition = true)
        assertFalse(host.shieldActive)
        assertEquals(shows, host.shieldShows)

        // Back on the block screen, also before it gets focus, leaving is covered again.
        enforcement.onBlockScreenResumed(generation, focused = false)
        enforcement.onBlockScreenPaused(generation, shieldTransition = true)
        assertTrue(host.shieldActive)
        assertEquals(shows + 1, host.shieldShows)
    }

    @Test
    fun `no transition shield once the launcher or system UI is in front`() = runBlocking<Unit> {
        var transient = false
        val enforcement = EnforcementController(host, PolicyEngine(), stateStore, usage, isTransientForeground = { transient })
        publish(state())

        for (exempt in listOf(LAUNCHER, SYSTEM_UI)) {
            val generation = showBlockScreen(enforcement)
            enforcement.onForeground(exempt)
            enforcement.onBlockScreenPaused(generation, shieldTransition = true)
            assertFalse(host.shieldActive)
        }

        // The shade only overlays the block screen: opening a blocked app from its notification stays covered.
        val generation = showBlockScreen(enforcement)
        transient = true
        enforcement.onForeground(SYSTEM_UI)
        enforcement.onBlockScreenPaused(generation, shieldTransition = true)
        assertTrue(host.shieldActive)
    }

    @Test
    fun `a late launcher event before our own one does not leave the block screen uncovered`() = runBlocking<Unit> {
        publish(state())
        val generation = showBlockScreen(controller)

        controller.onForeground(LAUNCHER)
        controller.onForeground(OWN)
        controller.onBlockScreenPaused(generation, shieldTransition = true)
        assertTrue(host.shieldActive)
    }

    @Test
    fun `a stale or cleared block attaches no transition shield`() = runBlocking<Unit> {
        var now = 10_000L
        val enforcement = EnforcementController(host, PolicyEngine(), stateStore, usage, clock = { now })
        publish(state())
        val staleGeneration = showBlockScreen(enforcement)
        now += 150L
        val generation = showBlockScreen(enforcement)
        assertTrue(generation > staleGeneration)
        val shows = host.shieldShows

        enforcement.onBlockScreenPaused(staleGeneration, shieldTransition = true)
        assertEquals(shows, host.shieldShows)

        enforcement.onBlockScreenResumed(generation)
        enforcement.clearActiveBlock()
        enforcement.onBlockScreenPaused(generation, shieldTransition = true)
        assertEquals(shows, host.shieldShows)
        assertFalse(host.shieldActive)
    }

    @Test
    fun `the main screen dismisses a transition shield but not the shield of a launching block`() = runBlocking<Unit> {
        var now = 10_000L
        val enforcement = EnforcementController(host, PolicyEngine(), stateStore, usage, clock = { now })
        publish(state())

        // Main screen in front while the first block is still launching its block screen.
        enforcement.onForeground("com.tiktok")
        enforcement.onMainScreenResumed()
        assertTrue(host.shieldActive)

        now += 150L
        val generation = showBlockScreen(enforcement)
        enforcement.onBlockScreenPaused(generation, shieldTransition = true)
        assertTrue(host.shieldActive)
        enforcement.onMainScreenResumed()
        assertFalse(host.shieldActive)
        assertNotNull(enforcement.activeBlock.value)

        // A newer block started after the transition shield keeps its own shield.
        enforcement.onBlockScreenResumed(generation)
        enforcement.onBlockScreenPaused(generation, shieldTransition = true)
        enforcement.onForeground("com.tiktok")
        assertTrue(enforcement.activeBlock.value!!.generation > generation)
        enforcement.onMainScreenResumed()
        assertTrue(host.shieldActive)
    }

    @Test
    fun `an older clear does not remove a newer block or its shield`() = runBlocking<Unit> {
        var now = 10_000L
        val enforcement = EnforcementController(host, PolicyEngine(), stateStore, usage, clock = { now })
        publish(state())

        enforcement.onForeground("com.tiktok")
        val firstGen = enforcement.activeBlock.value!!.generation

        now += 150L
        enforcement.onForeground("com.tiktok")
        val secondGen = enforcement.activeBlock.value!!.generation
        assertTrue(secondGen > firstGen)
        assertTrue(host.shieldActive)
        assertEquals(secondGen, host.pendingLaunchGeneration)

        // A stale clear targeting the first generation must leave the newer block, shield and pending launch intact.
        enforcement.clearActiveBlock(expectedGeneration = firstGen)
        assertEquals(secondGen, enforcement.activeBlock.value?.generation)
        assertTrue(host.shieldActive)
        assertEquals(secondGen, host.pendingLaunchGeneration)
        assertTrue(host.clearedGenerations.isEmpty())

        // Clearing the current generation removes it.
        enforcement.clearActiveBlock(expectedGeneration = secondGen)
        assertNull(enforcement.activeBlock.value)
        assertFalse(host.shieldActive)
        assertNull(host.pendingLaunchGeneration)
        assertEquals(listOf(secondGen), host.clearedGenerations)
    }

    @Test
    fun `a blocked app stays blocked across repeated foreground checks`() = runBlocking<Unit> {
        publish(state())

        controller.onForeground("com.tiktok")
        val decision = controller.onForeground("com.tiktok")

        assertEquals(Decision.Block(BlockReason.APP_BLOCKED), decision)
        assertNotNull(controller.activeBlock.value)
    }

    @Test
    fun `protected-screen block survives transitional Back events and state refreshes`() = runBlocking<Unit> {
        var now = 10_000L
        val guard = SettingsGuard("Saidatela", "Saidatela protection")
        val enforcement = EnforcementController(
            host,
            PolicyEngine(),
            stateStore,
            usage,
            requestedPermission = { guard.requestedPermission },
            onForegroundPackage = { pkg -> guard.onForeground(pkg, OWN) },
            clock = { now }
        )
        publish(state(settingsBlocked = false))

        guard.startPermissionRequest(PermissionId.ACCESSIBILITY)
        assertEquals(Decision.Allow(countsUsage = false), enforcement.onForeground(SETTINGS))

        // Protected screen detected: request is cleared before bouncing back/home.
        guard.finishPermissionRequest()
        enforcement.blockProtectedScreen(SETTINGS)
        assertNull(guard.requestedPermission)
        assertEquals(BlockReason.PROTECTED_SCREEN, enforcement.activeBlock.value?.reason)
        assertEquals(listOf(BlockReason.PROTECTED_SCREEN), host.shownBlocks)

        // Transitional GLOBAL_ACTION_BACK window event for Settings must not clear the block before BlockedActivity opens.
        now += 100L
        assertEquals(Decision.Block(BlockReason.PROTECTED_SCREEN), enforcement.onForeground(SETTINGS))
        assertEquals(BlockReason.PROTECTED_SCREEN, enforcement.activeBlock.value?.reason)
        assertEquals(listOf(BlockReason.PROTECTED_SCREEN), host.shownBlocks)

        // Home and BlockedActivity keep the block up, and state refreshes keep it while protection stays active.
        now += 150L
        assertEquals(Decision.Allow(countsUsage = false), enforcement.onForeground(LAUNCHER))
        now += 200L
        assertEquals(Decision.Allow(countsUsage = false), enforcement.onForeground(OWN))
        enforcement.refreshActiveBlock()
        assertEquals(BlockReason.PROTECTED_SCREEN, enforcement.activeBlock.value?.reason)

        // Switching to another allowed app lifts the block.
        assertEquals(Decision.Allow(countsUsage = true), enforcement.onForeground("com.example.notes"))
        assertNull(enforcement.activeBlock.value)

        // When settingsBlocked = true, transitional Back does not overwrite PROTECTED_SCREEN with SETTINGS_BLOCKED.
        host.shownBlocks.clear()
        publish(state(settingsBlocked = true))
        now += 2_000L
        enforcement.blockProtectedScreen(SETTINGS)
        now += 100L
        assertEquals(Decision.Block(BlockReason.PROTECTED_SCREEN), enforcement.onForeground(SETTINGS))
        assertEquals(BlockReason.PROTECTED_SCREEN, enforcement.activeBlock.value?.reason)
        assertEquals(listOf(BlockReason.PROTECTED_SCREEN), host.shownBlocks)

        // After the settle window, reopening Settings is blocked normally as SETTINGS_BLOCKED.
        now += 2_000L
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), enforcement.onForeground(SETTINGS))
        assertEquals(BlockReason.SETTINGS_BLOCKED, enforcement.activeBlock.value?.reason)

        // Pausing protection clears a PROTECTED_SCREEN block on refresh.
        now += 2_000L
        enforcement.blockProtectedScreen(SETTINGS)
        publish(state(protectionActive = false, settingsBlocked = false))
        enforcement.refreshActiveBlock()
        assertNull(enforcement.activeBlock.value)
    }

    @Test
    fun `leaving Settings via Home or returning to Saidatela ends the permission request`() = runBlocking<Unit> {
        val guard = SettingsGuard("Saidatela", "Saidatela protection")
        val enforcement = EnforcementController(
            host,
            PolicyEngine(),
            stateStore,
            usage,
            requestedPermission = { guard.requestedPermission },
            onForegroundPackage = { pkg -> guard.onForeground(pkg, OWN) }
        )
        publish(state(settingsBlocked = true))

        // Launch Settings permission request (even if StartActivityForResult returns RESULT_CANCELED early on a trampoline).
        guard.startPermissionRequest(PermissionId.USAGE_ACCESS)
        assertEquals(Decision.Allow(countsUsage = false), enforcement.onForeground(OWN))
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)
        assertEquals(Decision.Allow(countsUsage = false), enforcement.onForeground(SETTINGS))
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)

        // Leaving Settings via Home clears the request so Settings is blocked again.
        assertEquals(Decision.Allow(countsUsage = false), enforcement.onForeground(LAUNCHER))
        assertNull(guard.requestedPermission)
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), enforcement.onForeground(SETTINGS))

        // Returning directly to Saidatela after entering Settings also clears the request.
        guard.startPermissionRequest(PermissionId.OVERLAY)
        assertEquals(Decision.Allow(countsUsage = false), enforcement.onForeground(SETTINGS))
        assertEquals(Decision.Allow(countsUsage = false), enforcement.onForeground(OWN))
        assertNull(guard.requestedPermission)
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), enforcement.onForeground(SETTINGS))
    }

    @Test
    fun `notification shade over Settings does not end the permission request on events or ticks`() = runBlocking<Unit> {
        val guard = SettingsGuard("Saidatela", "Saidatela protection")
        val foreground = ForegroundTracker()
        val enforcement = EnforcementController(
            host,
            PolicyEngine(),
            stateStore,
            usage,
            requestedPermission = { guard.requestedPermission },
            onForegroundPackage = { pkg -> guard.onForeground(pkg, OWN, foreground.isTransient(pkg)) }
        )
        publish(state(settingsBlocked = true))

        // Same order as the accessibility service: update the tracker, then hand the package to enforcement.
        fun windowEvent(pkg: String, transient: Boolean = false): Decision {
            foreground.update(pkg, transient)
            return enforcement.onForeground(pkg)
        }
        // Monitor service tick: the last foreground package is evaluated again every second.
        fun tick(): Decision? = enforcement.onForegroundTick(foreground.current.value)

        guard.startPermissionRequest(PermissionId.USAGE_ACCESS)
        assertEquals(Decision.Allow(countsUsage = false), windowEvent(SETTINGS))

        // Pulling down the shade, ticking while it is open, then closing it without a new Settings event.
        assertEquals(Decision.Allow(countsUsage = false), windowEvent(SYSTEM_UI, transient = true))
        assertEquals(Decision.Allow(countsUsage = false), tick())
        assertEquals(Decision.Allow(countsUsage = false), tick())
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)
        assertEquals(Decision.Allow(countsUsage = false), windowEvent(SETTINGS))
        assertEquals(Decision.Allow(countsUsage = false), tick())
        assertEquals(PermissionId.USAGE_ACCESS, guard.requestedPermission)
        assertNull(enforcement.activeBlock.value)

        // System UI as a real window (Recents) still ends the request, also when only the tick sees it.
        foreground.update(SYSTEM_UI, transient = false)
        tick()
        assertNull(guard.requestedPermission)
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), windowEvent(SETTINGS))

        // Home after the shade ends the request too.
        guard.startPermissionRequest(PermissionId.OVERLAY)
        windowEvent(SETTINGS)
        windowEvent(SYSTEM_UI, transient = true)
        windowEvent(LAUNCHER)
        tick()
        assertNull(guard.requestedPermission)
    }

    companion object {
        private const val OWN = "com.saidatela.app"
        private const val LAUNCHER = "com.google.android.apps.nexuslauncher"
        private const val SETTINGS = "com.android.settings"
        private const val SYSTEM_UI = "com.android.systemui"
    }
}
