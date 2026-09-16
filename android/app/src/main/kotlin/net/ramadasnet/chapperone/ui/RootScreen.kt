package net.ramadasnet.chapperone.ui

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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.data.store.StateStore
import net.ramadasnet.chapperone.sync.PairingPayload
import net.ramadasnet.chapperone.ui.components.UnlockMethod
import net.ramadasnet.chapperone.ui.screens.HomeScreen
import net.ramadasnet.chapperone.ui.screens.PairingScreen
import net.ramadasnet.chapperone.ui.screens.ParentAreaScreen
import net.ramadasnet.chapperone.ui.screens.PermissionsScreen
import net.ramadasnet.chapperone.ui.screens.PinSetupScreen

/**
 * Root router of the main activity: pairing -> permissions -> optional PIN -> home, with the parent area and the
 * "fix permissions" flow reachable from home. Reacts to unlinking (back to pairing) through `Unlinker.paired`.
 */
@Composable
fun RootScreen(pendingPairing: StateFlow<PairingPayload?>, onPairingConsumed: () -> Unit) {
    val scope = rememberCoroutineScope()
    val paired by AppGraph.unlinker.paired.collectAsStateWithLifecycle()
    val step by AppGraph.stateStore.onboardingStep.collectAsStateWithLifecycle(initialValue = null)
    val prefilled by pendingPairing.collectAsStateWithLifecycle()
    var parentArea by rememberSaveable { mutableStateOf<String?>(null) }
    var fixingPermissions by rememberSaveable { mutableStateOf(false) }
    var protectionIncomplete by rememberSaveable { mutableStateOf(AppGraph.enforcement.protectionIncomplete) }

    // Poll the permission status while the app is visible so the banner reacts to changes made in Settings.
    LaunchedEffect(paired) {
        while (paired) {
            protectionIncomplete = AppGraph.enforcement.refreshPermissions()
            delay(3_000L)
        }
    }

    // Leaving the home flow resets the sub screens.
    LaunchedEffect(paired) {
        if (!paired) {
            parentArea = null
            fixingPermissions = false
        }
    }

    when {
        !paired -> PairingScreen(prefilled = prefilled, onPrefilledConsumed = onPairingConsumed)

        step == null -> Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }

        step == StateStore.STEP_PERMISSIONS -> PermissionsScreen(onDone = {
            scope.launch { AppGraph.stateStore.setOnboardingStep(StateStore.STEP_PIN) }
        })

        step == StateStore.STEP_PIN -> PinSetupScreen(onDone = {
            AppGraph.settingsGuard.revokeGrace()
            scope.launch { AppGraph.stateStore.setOnboardingStep(StateStore.STEP_DONE) }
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

        parentArea != null -> ParentAreaScreen(onClose = {
            val method = parentArea
            parentArea = null
            AppGraph.settingsGuard.revokeGrace()
            // Unlocking with an online code paused protection for 10 minutes: resume it when the parent leaves.
            if (method == UnlockMethod.CODE.name) {
                scope.launch { AppGraph.protection.reactivate("manual") }
            }
        })

        else -> HomeScreen(
            protectionIncomplete = protectionIncomplete,
            onFixPermissions = { fixingPermissions = true },
            onParentAreaUnlocked = { method -> parentArea = method.name }
        )
    }
}
