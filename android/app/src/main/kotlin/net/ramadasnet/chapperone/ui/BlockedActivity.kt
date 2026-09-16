package net.ramadasnet.chapperone.ui

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.domain.BlockReason
import net.ramadasnet.chapperone.ui.screens.BlockedScreen
import net.ramadasnet.chapperone.ui.theme.ChapperoneTheme

/**
 * Full screen "Blocked" view shown on top of blocked apps (and the lock screen). Back is disabled; the activity
 * closes itself as soon as the EnforcementController lifts the block. Hosts the hidden PIN / online code forms.
 */
class BlockedActivity : ComponentActivity() {

    private var reason by mutableStateOf(BlockReason.APP_BLOCKED)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        reason = readReason(intent)
        configureWindow()

        // The child must not be able to dismiss the screen with the back gesture.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // Intentionally ignored.
            }
        })

        setContent {
            ChapperoneTheme(darkTheme = true) {
                BlockedScreen(
                    reason = reason,
                    hasPin = AppGraph.protection.hasPin,
                    onPinUnlock = { pin, minutes -> AppGraph.protection.disableWithPin(pin, minutes).also { if (it.isSuccess) finishBlock() } },
                    onCodeUnlock = { code, minutes -> AppGraph.protection.disableWithCode(code, minutes).also { if (it.isSuccess) finishBlock() } },
                    onOpenApp = { openMainApp() }
                )
            }
        }

        // Close automatically when the block is lifted (state change, window opened, protection paused...).
        lifecycleScope.launch {
            AppGraph.enforcement.activeBlock.collectLatest { block ->
                if (block == null) {
                    finishBlock()
                } else {
                    reason = block.reason
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        reason = readReason(intent)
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
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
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

    /** Clears the block and closes the screen. */
    private fun finishBlock() {
        AppGraph.enforcement.clearActiveBlock()
        if (!isFinishing) {
            finishAndRemoveTask()
        }
    }

    /** Opens the main app (used to restore missing permissions). */
    private fun openMainApp() {
        val intent = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        startActivity(intent)
    }

    companion object {
        const val EXTRA_REASON = "reason"
    }
}
