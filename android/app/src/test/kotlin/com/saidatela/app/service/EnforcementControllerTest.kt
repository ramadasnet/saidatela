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
import com.saidatela.app.domain.PolicyInput
import com.saidatela.app.domain.TimeRules
import org.junit.Test

/**
 * Active block lifecycle: the block must end when an allowed app comes to the foreground (so usage counting
 * continues after any block event) while the launcher and the block screen itself keep it up.
 */
class EnforcementControllerTest {

    private class FakeHost(override val ownPackage: String = OWN) : EnforcementHost {
        val shownBlocks = mutableListOf<BlockReason>()
        var missingRequired = false

        override fun showBlockScreen(packageName: String, reason: BlockReason, afterHome: Boolean) {
            shownBlocks += reason
        }

        override fun launcherPackages(): Set<String> = setOf(LAUNCHER)
        override fun missingRequired(nextDnsEnabled: Boolean): Boolean = missingRequired
    }

    private val dataStore = InMemoryDataStore()
    private val stateStore = StateStore(dataStore, CoroutineScope(Dispatchers.Unconfined))
    private val usage = UsageSession(UsageStore(dataStore), stateStore)
    private val host = FakeHost()
    private var permissionGrace = false
    private val controller = EnforcementController(host, PolicyEngine(), stateStore, usage) { permissionGrace }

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
    fun `the permission grace lets Settings and the VPN consent through the rules`() = runBlocking<Unit> {
        stateStore.setOnboardingStep(StateStore.STEP_DONE)
        stateStore.onboardingStep.first { it == StateStore.STEP_DONE }
        publish(state(settingsBlocked = true))
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), controller.evaluate(SETTINGS))
        assertTrue(controller.shouldGuardSettings(SETTINGS))

        permissionGrace = true
        assertEquals(Decision.Allow(countsUsage = false), controller.evaluate(SETTINGS))
        assertEquals(Decision.Allow(countsUsage = false), controller.evaluate(PolicyInput.VPN_DIALOGS_PACKAGE))
        assertEquals(Decision.Block(BlockReason.APP_BLOCKED), controller.evaluate("com.tiktok"))
        assertFalse(controller.shouldGuardSettings(SETTINGS))

        permissionGrace = false
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), controller.evaluate(SETTINGS))
        assertTrue(controller.shouldGuardSettings(SETTINGS))
    }

    @Test
    fun `initial setup allows permission screens even without launch grace`() = runBlocking<Unit> {
        stateStore.setOnboardingStep(StateStore.STEP_PERMISSIONS)
        stateStore.onboardingStep.first { it == StateStore.STEP_PERMISSIONS }
        publish(state(settingsBlocked = true))

        assertEquals(Decision.Allow(countsUsage = false), controller.onForeground(SETTINGS))
        assertEquals(Decision.Allow(countsUsage = false), controller.onForeground(PolicyInput.VPN_DIALOGS_PACKAGE))
        assertEquals(Decision.Block(BlockReason.APP_BLOCKED), controller.onForeground("com.tiktok"))
        assertFalse(controller.shouldGuardSettings(SETTINGS))
        assertTrue(controller.shouldGuardSettings("com.android.vending"))

        stateStore.setOnboardingStep(StateStore.STEP_DONE)
        stateStore.onboardingStep.first { it == StateStore.STEP_DONE }
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), controller.onForeground(SETTINGS))
        assertTrue(controller.shouldGuardSettings(SETTINGS))
    }

    @Test
    fun `a missing required permission never blocks the VPN consent dialog`() = runBlocking<Unit> {
        stateStore.setOnboardingStep(StateStore.STEP_DONE)
        stateStore.onboardingStep.first { it == StateStore.STEP_DONE }
        host.missingRequired = true
        publish(state())
        controller.refreshPermissions()

        assertTrue(controller.evaluate(PolicyInput.VPN_DIALOGS_PACKAGE) is Decision.Allow)
    }

    @Test
    fun `a blocked app stays blocked across repeated foreground checks`() = runBlocking<Unit> {
        publish(state())

        controller.onForeground("com.tiktok")
        val decision = controller.onForeground("com.tiktok")

        assertEquals(Decision.Block(BlockReason.APP_BLOCKED), decision)
        assertNotNull(controller.activeBlock.value)
    }

    companion object {
        private const val OWN = "com.saidatela.app"
        private const val LAUNCHER = "com.google.android.apps.nexuslauncher"
        private const val SETTINGS = "com.android.settings"
    }
}
