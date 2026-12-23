package com.saidatela.app.ui

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import com.saidatela.app.AppGraph
import com.saidatela.app.R
import com.saidatela.app.data.api.ApiException
import com.saidatela.app.data.model.GuardianCodeConfig
import com.saidatela.app.data.model.TimeRequestBody
import com.saidatela.app.domain.BlockReason
import com.saidatela.app.ui.screens.BlockedScreen
import com.saidatela.app.ui.theme.SaidatelaTheme

/**
 * Full screen "Blocked" view shown on top of blocked apps (and the lock screen). Back is disabled; the activity
 * closes itself as soon as the EnforcementController lifts the block. Hosts the guardian code form.
 */
class BlockedActivity : ComponentActivity() {

    private var reason by mutableStateOf(BlockReason.APP_BLOCKED)
    private var blockGeneration = 0L
    private var openingOwnApp = false

    /** Releases the "keep screen on" flag again so an untouched block screen does not drain the battery. */
    private val windowHandler = Handler(Looper.getMainLooper())
    private val keepAwake = KeepAwake(
        KEEP_SCREEN_ON_MILLIS,
        { runnable, delay -> windowHandler.postDelayed(runnable, delay) },
        { runnable -> windowHandler.removeCallbacks(runnable) },
        { awake ->
            if (awake) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        reason = readReason(intent)
        blockGeneration = readGeneration(intent)
        configureWindow()
        keepAwake.poke()

        // The child must not be able to dismiss the screen with the back gesture.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // Intentionally ignored.
            }
        })

        setContent {
            val state by AppGraph.stateStore.state.collectAsStateWithLifecycle()
            SaidatelaTheme(darkTheme = true) {
                BlockedScreen(
                    reason = reason,
                    digits = state?.guardianCode?.digits ?: GuardianCodeConfig().digits,
                    onUnlock = { code, minutes -> AppGraph.protection.pauseWithGuardianCode(code, minutes).also { if (it.isSuccess) finishBlock() } },
                    onOpenApp = { openMainApp() },
                    presets = state?.config?.extraTimePresets.orEmpty(),
                    onRequestTime = { minutes -> requestTime(minutes) },
                    onRefreshRequest = { currentRequest() },
                    bonuses = state?.bonuses,
                    onUseBonus = { AppGraph.sync.useBonus() }
                )
            }
        }

        // Close automatically when the block is lifted (state change, window opened, protection paused...).
        lifecycleScope.launch {
            AppGraph.enforcement.activeBlock.collectLatest { block ->
                if (block == null) {
                    if (!isFinishing) {
                        finishAndRemoveTask()
                    }
                } else {
                    reason = block.reason
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        openingOwnApp = false
        AppGraph.enforcement.onBlockScreenResumed(blockGeneration, focused = hasWindowFocus())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            AppGraph.enforcement.onBlockScreenResumed(blockGeneration)
        } else {
            // No transition shield on focus loss alone: the shade, keyboard picker, autofill and power menu take focus
            // while this screen still covers the blocked app. Really leaving it always goes through onPause.
            AppGraph.enforcement.onBlockScreenPaused(blockGeneration)
        }
    }

    override fun onPause() {
        AppGraph.enforcement.onBlockScreenPaused(blockGeneration, shieldTransition = !isFinishing && !openingOwnApp)
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val newReason = readReason(intent)
        val newGeneration = readGeneration(intent)
        val duplicate = lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) &&
            readReason(this.intent) == newReason &&
            this.intent.getStringExtra(EXTRA_PACKAGE) == intent.getStringExtra(EXTRA_PACKAGE)
        setIntent(intent)
        reason = newReason
        blockGeneration = newGeneration
        if (hasWindowFocus()) {
            AppGraph.enforcement.onBlockScreenResumed(blockGeneration)
        }
        if (!duplicate) keepAwake.poke()
    }

    /** Shows the activity over the lock screen and turns the screen on (manifest flags plus runtime API). */
    private fun configureWindow() {
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
    }

    /** Every interaction restarts the short keep-screen-on window. */
    override fun onUserInteraction() {
        super.onUserInteraction()
        keepAwake.poke()
    }

    override fun onDestroy() {
        keepAwake.cancel()
        windowHandler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    /** Reads the block reason from the intent, defaulting to a generic app block. */
    private fun readReason(intent: Intent?): BlockReason {
        val raw = intent?.getStringExtra(EXTRA_REASON) ?: return BlockReason.APP_BLOCKED
        return try {
            BlockReason.valueOf(raw)
        } catch (error: IllegalArgumentException) {
            BlockReason.APP_BLOCKED
        }
    }

    /** Reads the block generation from the intent, or 0 when absent. */
    private fun readGeneration(intent: Intent?): Long = intent?.getLongExtra(EXTRA_GENERATION, 0L) ?: 0L

    /** Clears the block and closes the screen. */
    private fun finishBlock() {
        AppGraph.enforcement.clearActiveBlock()
        if (!isFinishing) {
            finishAndRemoveTask()
        }
    }

    /** Asks the parents for more time (block screen when the allowance is exhausted). */
    private suspend fun requestTime(minutes: Int): Result<String> {
        return try {
            val response = AppGraph.api.requestTime(TimeRequestBody(minutes = minutes))
            Result.success(response.status)
        } catch (error: ApiException) {
            if (error.isUnauthorized) AppGraph.unlinker.unlink("401 on time-request")
            Result.failure(IllegalStateException(error.statusMessage))
        } catch (error: Exception) {
            Result.failure(IllegalStateException(getString(R.string.error_network)))
        }
    }

    /** Polls the latest extra-time request of today, if any. */
    private suspend fun currentRequest(): Result<String?> {
        return try {
            Result.success(AppGraph.api.currentTimeRequest()?.status)
        } catch (error: ApiException) {
            if (error.isUnauthorized) AppGraph.unlinker.unlink("401 on time-request")
            Result.failure(IllegalStateException(error.statusMessage))
        } catch (error: Exception) {
            Result.failure(IllegalStateException(getString(R.string.error_network)))
        }
    }

    /** Opens the main app (used to restore missing permissions). */
    private fun openMainApp() {
        openingOwnApp = true
        val intent = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        startActivity(intent)
    }

    companion object {
        const val EXTRA_REASON = "reason"
        const val EXTRA_PACKAGE = "package"
        const val EXTRA_GENERATION = "generation"

        /** How long the block screen keeps the screen on after the last interaction (battery friendly trade off). */
        private const val KEEP_SCREEN_ON_MILLIS = 60_000L
    }
}
