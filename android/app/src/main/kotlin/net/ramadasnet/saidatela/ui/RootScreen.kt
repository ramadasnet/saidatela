package net.ramadasnet.saidatela.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.data.store.StateStore
import net.ramadasnet.saidatela.sync.PairingPayload
import net.ramadasnet.saidatela.ui.screens.HomeScreen
import net.ramadasnet.saidatela.ui.screens.PairingScreen
import net.ramadasnet.saidatela.ui.screens.ParentAreaScreen
import net.ramadasnet.saidatela.ui.screens.PermissionsScreen

/**
 * Root router of the main activity: pairing -> permissions -> home, with the guardian area and the "fix permissions"
 * flow reachable from home. Reacts to unlinking (back to pairing) through `Unlinker.paired`.
 */
@Composable
fun RootScreen(pendingPairing: StateFlow<PairingPayload?>, onPairingConsumed: () -> Unit) {
    val scope = rememberCoroutineScope()
    val paired by AppGraph.unlinker.paired.collectAsStateWithLifecycle()
    val step by AppGraph.stateStore.onboardingStep.collectAsStateWithLifecycle(initialValue = null)
    val prefilled by pendingPairing.collectAsStateWithLifecycle()
    var parentArea by rememberSaveable { mutableStateOf(false) }
    var fixingPermissions by rememberSaveable { mutableStateOf(false) }
    var protectionIncomplete by rememberSaveable { mutableStateOf(AppGraph.enforcement.protectionIncomplete) }

    // Poll the permission status while the app is visible so the banner reacts to changes made in Settings.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle, paired) {
        if (!paired) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (currentCoroutineContext().isActive) {
                protectionIncomplete = AppGraph.enforcement.refreshPermissions()
                delay(3_000L)
            }
        }
    }

    // Leaving the home flow resets the sub screens.
    LaunchedEffect(paired) {
        if (!paired) {
            parentArea = false
            fixingPermissions = false
        }
    }

    when {
        !paired -> PairingScreen(prefilled = prefilled, onPrefilledConsumed = onPairingConsumed)

        step == null -> Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }

        // Any other step (done, or the legacy PIN step) shows home.
        step == StateStore.STEP_PERMISSIONS -> PermissionsScreen(onDone = {
            AppGraph.settingsGuard.revokeGrace()
            scope.launch { AppGraph.stateStore.setOnboardingStep(StateStore.STEP_DONE) }
            // Protection is now set up: upload the full app list so the dashboard can offer every app.
            AppGraph.scope.launch { AppGraph.sync.syncApps(force = true) }
        })

        fixingPermissions -> PermissionsScreen(
            onDone = {
                AppGraph.settingsGuard.revokeGrace()
                fixingPermissions = false
            },
            onBack = {
                AppGraph.settingsGuard.revokeGrace()
                fixingPermissions = false
            }
        )

        parentArea -> ParentAreaScreen(onClose = {
            parentArea = false
            AppGraph.settingsGuard.revokeGrace()
            // The guardian code paused protection: resume it when the guardian leaves (the chosen auto reactivation
            // time is only the safety net if the guardian area is left open).
            scope.launch { AppGraph.protection.reactivate("manual") }
        })

        else -> HomeScreen(
            protectionIncomplete = protectionIncomplete,
            onFixPermissions = { fixingPermissions = true },
            onParentAreaUnlocked = { parentArea = true }
        )
    }
}
