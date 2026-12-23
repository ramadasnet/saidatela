package com.saidatela.app.service

import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.View
import android.view.WindowManager
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import com.saidatela.app.R
import com.saidatela.app.data.model.DeviceState
import com.saidatela.app.data.store.StateStore
import com.saidatela.app.domain.AllowanceCalculator
import com.saidatela.app.domain.BlockReason
import com.saidatela.app.domain.Decision
import com.saidatela.app.domain.LocationFix
import com.saidatela.app.domain.PolicyEngine
import com.saidatela.app.domain.PolicyInput
import com.saidatela.app.domain.TimeRules
import com.saidatela.app.system.AppInventory
import com.saidatela.app.system.ChildNotifications
import com.saidatela.app.system.PermissionChecker
import com.saidatela.app.system.PermissionHealth
import com.saidatela.app.system.PermissionId
import com.saidatela.app.ui.BlockedActivity

/** A block currently being enforced. */
data class ActiveBlock(
    val packageName: String,
    val reason: BlockReason,
    val at: Long
)

/**
 * Android side effects and lookups used by the [EnforcementController]: own package identity, the blocked screen,
 * the launcher packages and the required permissions. Abstracted behind an interface so the block lifecycle is unit
 * testable.
 */
interface EnforcementHost {
    /** Package of the app itself: never blocked nor counted. */
    val ownPackage: String

    /** Attaches an immediate touch-blocking overlay shield before the home transition and block activity start. */
    fun showBlockShield() {}

    /**
     * Brings up the blocked screen on top of everything and posts a notification telling why the package was blocked.
     * `afterHome` is true when the home action was just requested.
     */
    fun showBlockScreen(packageName: String, reason: BlockReason, afterHome: Boolean)

    /** Removes any immediate touch-blocking overlay shield once the block activity is visible or the block ends. */
    fun dismissBlockShield() {}

    /** Packages of the installed launchers: never blocked nor counted. */
    fun launcherPackages(): Set<String>

    fun permissionHealth(): PermissionHealth
}

/** Production [EnforcementHost] over the Android APIs (context, permissions, app inventory and notifications). */
class AndroidEnforcementHost(
    private val context: Context,
    private val permissions: PermissionChecker,
    private val inventory: AppInventory,
    private val notifications: ChildNotifications
) : EnforcementHost {

    private val handler = Handler(Looper.getMainLooper())
    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var shieldView: View? = null
    private var pendingStart: Runnable? = null
    private val dismissShieldTimeout = Runnable { removeShieldOnMain() }

    override val ownPackage: String
        get() = context.packageName

    override fun showBlockShield() {
        showShield()
    }

    override fun showBlockScreen(packageName: String, reason: BlockReason, afterHome: Boolean) {
        // Cover the blocked app immediately with an opaque touch-blocking overlay so the child cannot tap anything
        // while the home transition and BlockedActivity start.
        showShield()
        val intent = Intent(context, BlockedActivity::class.java)
            .putExtra(BlockedActivity.EXTRA_REASON, reason.name)
            .putExtra(BlockedActivity.EXTRA_PACKAGE, packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        startBlockedActivity(intent)
        // The home action is asynchronous: the launcher can land on top of the blocked screen and hide it.
        // Schedule one non-starving follow-up start without cancelling an earlier pending follow-up.
        if (afterHome && pendingStart == null) {
            val followUp = Runnable {
                pendingStart = null
                startBlockedActivity(intent)
            }
            pendingStart = followUp
            handler.postDelayed(followUp, AFTER_HOME_DELAY_MILLIS)
        }
        // The missing permission already has its own persistent alert. Post notification off the critical path so
        // Choreographer can draw the overlay shield on the very next frame.
        if (reason != BlockReason.PROTECTION_INCOMPLETE) {
            handler.post { notifications.showBlocked(inventory.label(packageName), reason) }
        }
    }

    private fun startBlockedActivity(intent: Intent) {
        try {
            context.startActivity(intent)
        } catch (error: Exception) {
            Log.w(TAG, "Could not show the blocked screen: ${error.message}")
        }
    }

    override fun dismissBlockShield() {
        runOnMain {
            pendingStart?.let(handler::removeCallbacks)
            pendingStart = null
            removeShieldOnMain()
        }
    }

    private fun showShield() {
        if (!Settings.canDrawOverlays(context)) return
        runOnMain {
            handler.removeCallbacks(dismissShieldTimeout)
            if (shieldView == null) {
                val view = View(context).apply {
                    setBackgroundColor(ContextCompat.getColor(context, R.color.blocked_background))
                    isClickable = true
                    isFocusable = false
                    setOnTouchListener { _, _ -> true }
                }
                val type = if (Build.VERSION.SDK_INT >= 26) {
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                } else {
                    @Suppress("DEPRECATION")
                    WindowManager.LayoutParams.TYPE_PHONE
                }
                val params = WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.MATCH_PARENT,
                    type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.OPAQUE
                )
                try {
                    windowManager.addView(view, params)
                    shieldView = view
                } catch (error: Exception) {
                    Log.d(TAG, "Could not attach block shield: ${error.message}")
                }
            }
            handler.postDelayed(dismissShieldTimeout, SHIELD_TIMEOUT_MILLIS)
        }
    }

    private fun removeShieldOnMain() {
        handler.removeCallbacks(dismissShieldTimeout)
        val view = shieldView ?: return
        shieldView = null
        try {
            windowManager.removeViewImmediate(view)
        } catch (error: Exception) {
            Log.d(TAG, "Could not remove block shield: ${error.message}")
        }
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else handler.post(block)
    }

    override fun launcherPackages(): Set<String> = inventory.launcherPackages()

    override fun permissionHealth(): PermissionHealth = permissions.health()

    companion object {
        private const val TAG = "Enforcement"
        private const val AFTER_HOME_DELAY_MILLIS = 200L
        private const val SHIELD_TIMEOUT_MILLIS = 1_500L
    }
}

/**
 * Glue between the pure PolicyEngine and Android: gathers the inputs (state, usage, permissions, launcher), decides
 * for the foreground package, asks the accessibility service to go home and shows the BlockedActivity.
 * A permission request can reach its system package even when a policy blocks that package.
 */
class EnforcementController(
    private val host: EnforcementHost,
    private val engine: PolicyEngine,
    private val stateStore: StateStore,
    private val usage: UsageSession,
    private val locationFix: () -> LocationFix? = { null },
    private val requestedPermission: () -> PermissionId? = { null },
    private val onForegroundPackage: (String) -> Unit = {},
    private val clock: () -> Long = System::currentTimeMillis
) {
    private val mutableActiveBlock = MutableStateFlow<ActiveBlock?>(null)

    /** Block being shown right now, null when nothing is blocked. */
    val activeBlock: StateFlow<ActiveBlock?> = mutableActiveBlock

    /** Callback used to send the device to the home screen (set by the accessibility service). */
    @Volatile
    var homeAction: (() -> Boolean)? = null

    /** Callback that dismisses the picture-in-picture window of a package (set by the accessibility service). */
    @Volatile
    var dismissPictureInPictureAction: ((String) -> Boolean)? = null

    @Volatile
    private var launcherPackages: Set<String> = emptySet()

    @Volatile
    private var launcherRefreshedAt = 0L

    @Volatile
    private var permissionHealth = PermissionHealth()

    @Volatile
    private var lastShownPackage: String? = null

    @Volatile
    private var lastShownReason: BlockReason? = null

    @Volatile
    private var lastShownAt = 0L

    val permissionRepairNeeded: Boolean get() = permissionHealth.needsRepair

    /** Effective allowance for now, or null without state. */
    fun effectiveAllowance(state: DeviceState? = stateStore.current): AllowanceCalculator.Effective? {
        if (state == null) return null
        val today = TimeRules.now(state.timezone).toLocalDate()
        return AllowanceCalculator.effective(state, today, usage.date, usage.usedSeconds(), usage.usedAtSync)
    }

    /** Evaluates a package with the current state. Without state nothing is enforced. */
    fun evaluate(packageName: String, allowPermissionFlow: Boolean = true): Decision {
        val state = stateStore.current ?: return Decision.Allow(countsUsage = false)
        // The permission flow opened from the permissions screen must work whatever the rules say (Settings blocked,
        // time up, outside the window, schedules...), or a newly required permission could never be granted.
        if (allowPermissionFlow && isPermissionFlowPackage(packageName)) {
            return Decision.Allow(countsUsage = false)
        }

        val exempt = isExempt(packageName)

        // A missing required permission blocks everything except Settings (needed to restore it), the launcher and us.
        if (permissionHealth.missingRequired && state.protection.active && state.restricted && !exempt && !PolicyInput.DEFAULT_SETTINGS_PACKAGES.contains(packageName)) {
            return Decision.Block(BlockReason.PROTECTION_INCOMPLETE)
        }

        val allowance = effectiveAllowance(state)
        val input = PolicyInput(
            state = state,
            now = TimeRules.now(state.timezone),
            packageName = packageName,
            remainingSeconds = allowance?.remainingSeconds,
            window = if (allowance != null) allowance.window else state.window,
            ownPackage = host.ownPackage,
            launcherPackages = launchers(),
            locationFix = locationFix()
        )
        return engine.evaluate(input)
    }

    /**
     * Handles a foreground change. Returns the decision. When blocked: home action (if available) + blocked screen.
     * `fromAccessibility` distinguishes the real time source from the UsageStats fallback.
     */
    fun onForeground(packageName: String): Decision {
        onForegroundPackage(packageName)
        val active = mutableActiveBlock.value
        if (active != null && active.reason == BlockReason.PROTECTED_SCREEN && active.packageName == packageName && shouldGuardSettings() && clock() - active.at < PROTECTED_SCREEN_SETTLE_MILLIS) {
            return Decision.Block(BlockReason.PROTECTED_SCREEN)
        }
        val decision = evaluate(packageName)
        when (decision) {
            is Decision.Block -> block(packageName, decision.reason)
            is Decision.Allow -> {
                // Lift the block when the blocked package turns allowed again or when the child moved on to an
                // allowed app, so usage counting continues. Exempt packages (the launcher we were sent to by the
                // home action, our own block screen, system UI) never lift it.
                if (active != null && (active.packageName == packageName || !isExempt(packageName))) {
                    clearActiveBlock()
                }
            }
        }
        return decision
    }

    /** Rechecks a schedule or manual block (both end at a set time) even when the block screen obscures the app it was blocking. */
    fun onForegroundTick(packageName: String?): Decision? {
        val reason = mutableActiveBlock.value?.reason
        if ((reason == BlockReason.SCHEDULE || reason == BlockReason.MANUAL_BLOCK) && (packageName == null || isExempt(packageName))) {
            refreshActiveBlock()
        }
        return packageName?.let(::onForeground)
    }

    /** Re-evaluates the active block after a state or time change and lifts it when no longer justified. */
    fun refreshActiveBlock() {
        val active = mutableActiveBlock.value ?: return
        if (active.reason == BlockReason.PROTECTED_SCREEN) {
            if (!shouldGuardSettings()) clearActiveBlock()
            return
        }
        val decision = evaluate(active.packageName)
        if (decision is Decision.Allow) {
            clearActiveBlock()
        } else if (decision is Decision.Block && decision.reason != active.reason) {
            mutableActiveBlock.value = active.copy(reason = decision.reason)
        }
    }

    /** Shows a block for a package: shield touches immediately, go home when possible, and bring up the blocked screen. */
    fun block(packageName: String, reason: BlockReason) {
        val now = clock()
        mutableActiveBlock.value = ActiveBlock(packageName, reason, now)
        // Always attach the touch-blocking shield immediately, even during brief relaunch coalescing.
        host.showBlockShield()

        val recentlyShown = lastShownPackage == packageName && lastShownReason == reason && now - lastShownAt < RELAUNCH_DEBOUNCE_MILLIS
        if (recentlyShown) return

        lastShownPackage = packageName
        lastShownReason = reason
        lastShownAt = now
        try {
            dismissPictureInPictureAction?.invoke(packageName)
        } catch (error: Exception) {
            Log.d(TAG, "Picture-in-picture dismiss failed: ${error.message}")
        }
        val wentHome = try {
            homeAction?.invoke() ?: false
        } catch (error: Exception) {
            Log.d(TAG, "Home action failed: ${error.message}")
            false
        }
        host.showBlockScreen(packageName, reason, wentHome)
    }

    /** Dismisses the transient overlay shield once BlockedActivity has window focus and is interactive. */
    fun onBlockScreenResumed() {
        host.dismissBlockShield()
    }

    /** Clears relaunch coalescing when BlockedActivity loses focus so a rapid reopen relaunches it immediately. */
    fun onBlockScreenPaused() {
        lastShownAt = 0L
    }

    /** Whether the accessibility service should inspect a guarded package for tampering. */
    fun shouldGuardSettings(): Boolean {
        val state = stateStore.current ?: return false
        return state.protection.active && state.restricted
    }

    val isOnboarding: Boolean
        get() = stateStore.onboardingStep.value == StateStore.STEP_PERMISSIONS

    private fun isPermissionFlowPackage(packageName: String): Boolean =
        SettingsGuard.isPermissionFlowPackage(requestedPermission(), packageName)

    /** Explicit block used by the settings guard. */
    fun blockProtectedScreen(packageName: String) {
        block(packageName, BlockReason.PROTECTED_SCREEN)
    }

    /** Clears the active block (used when protection is paused or the screen turns off). */
    fun clearActiveBlock() {
        mutableActiveBlock.value = null
        lastShownPackage = null
        lastShownReason = null
        lastShownAt = 0L
        host.dismissBlockShield()
    }

    /** True when the package is never blocked nor counted (ourselves, the launcher, system UI). */
    private fun isExempt(packageName: String): Boolean =
        packageName == host.ownPackage || launchers().contains(packageName) || PolicyInput.DEFAULT_EXEMPT_PACKAGES.contains(packageName)

    /** Launcher packages, refreshed every few minutes (the default launcher can change). */
    private fun launchers(): Set<String> {
        val now = clock()
        if (launcherPackages.isEmpty() || now - launcherRefreshedAt > LAUNCHER_REFRESH_MILLIS) {
            launcherPackages = try {
                host.launcherPackages()
            } catch (error: Exception) {
                launcherPackages
            }
            launcherRefreshedAt = now
        }
        return launcherPackages
    }

    /** Updates permission health and returns whether to prompt for repair. A failed check keeps the last result. */
    fun refreshPermissions(): Boolean {
        permissionHealth = try {
            host.permissionHealth()
        } catch (error: Exception) {
            permissionHealth
        }
        return permissionRepairNeeded
    }

    companion object {
        private const val TAG = "Enforcement"
        private const val RELAUNCH_DEBOUNCE_MILLIS = 100L
        private const val PROTECTED_SCREEN_SETTLE_MILLIS = 1_500L
        private const val LAUNCHER_REFRESH_MILLIS = 5 * 60_000L
    }
}
