package net.ramadasnet.chapperone.service

import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import net.ramadasnet.chapperone.data.model.DeviceState
import net.ramadasnet.chapperone.data.store.StateStore
import net.ramadasnet.chapperone.domain.AllowanceCalculator
import net.ramadasnet.chapperone.domain.BlockReason
import net.ramadasnet.chapperone.domain.Decision
import net.ramadasnet.chapperone.domain.PolicyEngine
import net.ramadasnet.chapperone.domain.PolicyInput
import net.ramadasnet.chapperone.domain.TimeRules
import net.ramadasnet.chapperone.system.AppInventory
import net.ramadasnet.chapperone.system.PermissionChecker
import net.ramadasnet.chapperone.ui.BlockedActivity

/** A block currently being enforced. */
data class ActiveBlock(
    val packageName: String,
    val reason: BlockReason,
    val at: Long
)

/**
 * Glue between the pure PolicyEngine and Android: gathers the inputs (state, usage, permissions, launcher), decides
 * for the foreground package, asks the accessibility service to go home and shows the BlockedActivity.
 */
class EnforcementController(
    private val context: Context,
    private val engine: PolicyEngine,
    private val stateStore: StateStore,
    private val usage: UsageSession,
    private val permissions: PermissionChecker,
    private val inventory: AppInventory
) {
    private val mutableActiveBlock = MutableStateFlow<ActiveBlock?>(null)

    /** Block being shown right now, null when nothing is blocked. */
    val activeBlock: StateFlow<ActiveBlock?> = mutableActiveBlock

    /** Callback used to send the device to the home screen (set by the accessibility service). */
    @Volatile
    var homeAction: (() -> Boolean)? = null

    @Volatile
    private var launcherPackages: Set<String> = emptySet()

    @Volatile
    private var launcherRefreshedAt = 0L

    /** True when a required permission is missing while protection is active (refreshed by the monitor). */
    @Volatile
    var protectionIncomplete: Boolean = false

    /** Effective allowance for now, or null without state. */
    fun effectiveAllowance(state: DeviceState? = stateStore.current): AllowanceCalculator.Effective? {
        if (state == null) return null
        val today = TimeRules.now(state.timezone).toLocalDate()
        return AllowanceCalculator.effective(state, today, usage.date, usage.usedSeconds(), usage.usedAtSync)
    }

    /** Evaluates a package with the current state. Without state nothing is enforced. */
    fun evaluate(packageName: String): Decision {
        val state = stateStore.current ?: return Decision.Allow(countsUsage = false)
        val launchers = launchers()
        val exempt = packageName == context.packageName || launchers.contains(packageName) || PolicyInput.DEFAULT_EXEMPT_PACKAGES.contains(packageName)

        // A missing required permission blocks everything except Settings (needed to restore it), the launcher and us.
        if (protectionIncomplete && state.protection.active && !exempt && !PolicyInput.DEFAULT_SETTINGS_PACKAGES.contains(packageName)) {
            return Decision.Block(BlockReason.PROTECTION_INCOMPLETE)
        }

        val allowance = effectiveAllowance(state)
        val input = PolicyInput(
            state = state,
            now = TimeRules.now(state.timezone),
            packageName = packageName,
            remainingSeconds = allowance?.remainingSeconds,
            window = if (allowance != null) allowance.window else state.window,
            ownPackage = context.packageName,
            launcherPackages = launchers
        )
        return engine.evaluate(input)
    }

    /**
     * Handles a foreground change. Returns the decision. When blocked: home action (if available) + blocked screen.
     * `fromAccessibility` distinguishes the real time source from the UsageStats fallback.
     */
    fun onForeground(packageName: String): Decision {
        val decision = evaluate(packageName)
        when (decision) {
            is Decision.Block -> block(packageName, decision.reason)
            is Decision.Allow -> {
                val active = mutableActiveBlock.value
                if (active != null && active.packageName == packageName) {
                    mutableActiveBlock.value = null
                }
            }
        }
        return decision
    }

    /** Re-evaluates the active block after a state or time change and lifts it when no longer justified. */
    fun refreshActiveBlock() {
        val active = mutableActiveBlock.value ?: return
        val decision = evaluate(active.packageName)
        if (decision is Decision.Allow) {
            mutableActiveBlock.value = null
        } else if (decision is Decision.Block && decision.reason != active.reason) {
            mutableActiveBlock.value = active.copy(reason = decision.reason)
        }
    }

    /** Shows a block for a package: go home when possible and bring up the blocked screen (debounced). */
    fun block(packageName: String, reason: BlockReason) {
        val now = System.currentTimeMillis()
        val previous = mutableActiveBlock.value
        mutableActiveBlock.value = ActiveBlock(packageName, reason, now)

        val recentlyShown = previous != null && previous.reason == reason && now - previous.at < RELAUNCH_DEBOUNCE_MILLIS
        try {
            homeAction?.invoke()
        } catch (error: Exception) {
            Log.d(TAG, "Home action failed: ${error.message}")
        }
        if (!recentlyShown) {
            showBlockedScreen(reason)
        }
    }

    /** Explicit block used by the settings guard. */
    fun blockProtectedScreen(packageName: String) {
        block(packageName, BlockReason.PROTECTED_SCREEN)
    }

    /** Clears the active block (used when protection is paused or the screen turns off). */
    fun clearActiveBlock() {
        mutableActiveBlock.value = null
    }

    /** Starts BlockedActivity on top of everything. */
    private fun showBlockedScreen(reason: BlockReason) {
        val intent = Intent(context, BlockedActivity::class.java)
            .putExtra(BlockedActivity.EXTRA_REASON, reason.name)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        try {
            context.startActivity(intent)
        } catch (error: Exception) {
            Log.w(TAG, "Could not show the blocked screen: ${error.message}")
        }
    }

    /** Launcher packages, refreshed every few minutes (the default launcher can change). */
    private fun launchers(): Set<String> {
        val now = System.currentTimeMillis()
        if (launcherPackages.isEmpty() || now - launcherRefreshedAt > LAUNCHER_REFRESH_MILLIS) {
            launcherPackages = try {
                inventory.launcherPackages()
            } catch (error: Exception) {
                launcherPackages
            }
            launcherRefreshedAt = now
        }
        return launcherPackages
    }

    /** Recomputes the "protection incomplete" flag from the permissions. */
    fun refreshPermissions(): Boolean {
        val nextDns = stateStore.current?.config?.nextDns
        val nextDnsEnabled = nextDns != null && nextDns.enabled && !nextDns.code.isNullOrBlank()
        protectionIncomplete = permissions.missingRequired(nextDnsEnabled).isNotEmpty()
        return protectionIncomplete
    }

    companion object {
        private const val TAG = "Enforcement"
        private const val RELAUNCH_DEBOUNCE_MILLIS = 1_500L
        private const val LAUNCHER_REFRESH_MILLIS = 5 * 60_000L
    }
}
