package com.saidatela.app.ui

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import com.saidatela.app.AppGraph
import com.saidatela.app.service.MonitorService
import com.saidatela.app.sync.PairingPayload
import com.saidatela.app.ui.theme.SaidatelaTheme

/**
 * Single activity hosting the Compose flows (pairing, onboarding, home, parent area). Handles the
 * `saidatela://pair?code=...&api=...` deep link and refreshes the state when the app comes to the foreground.
 */
class MainActivity : ComponentActivity() {

    private val pendingPairing = MutableStateFlow<PairingPayload?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handleIntent(intent)
        setContent {
            SaidatelaTheme {
                RootScreen(pendingPairing = pendingPairing, onPairingConsumed = { pendingPairing.value = null })
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        AppGraph.enforcement.onMainScreenResumed()
        if (AppGraph.secureStore.isPaired) {
            MonitorService.start(this)
            lifecycleScope.launch {
                AppGraph.sync.heartbeat("app-open")
                AppGraph.sync.reportLocationIfDue()
            }
        } else {
            AppGraph.unlinker.retryPendingDeviceAdminRemoval()
        }
    }

    /** Extracts a pairing payload from a deep link intent, ignored once the device is paired. */
    private fun handleIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (AppGraph.secureStore.isPaired) return
        AppGraph.pairing.parsePayload(data.toString())?.let { pendingPairing.value = it }
    }
}
