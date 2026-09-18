package net.ramadasnet.chapperone.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.ui.components.PageScaffold

/**
 * Parent tools: re-run the permissions walkthrough, change or remove the PIN, force a sync and unlink instructions.
 * `onClose` is called when the parent leaves.
 */
@Composable
fun ParentAreaScreen(onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var showPermissions by rememberSaveable { mutableStateOf(false) }
    var showPinSetup by rememberSaveable { mutableStateOf(false) }
    var hasPin by rememberSaveable { mutableStateOf(AppGraph.protection.hasPin) }
    var message by rememberSaveable { mutableStateOf<String?>(null) }
    var syncing by rememberSaveable { mutableStateOf(false) }

    if (showPermissions) {
        PermissionsScreen(onDone = { showPermissions = false }, onBack = { showPermissions = false })
        return
    }
    if (showPinSetup) {
        PinSetupScreen(title = if (hasPin) "Change PIN" else "Set a PIN", allowSkip = false, onDone = {
            hasPin = AppGraph.protection.hasPin
            showPinSetup = false
        })
        return
    }

    PageScaffold(title = "Parent area", subtitle = "Tools for parents. Close this screen when you are done.") {
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Permissions", style = MaterialTheme.typography.titleMedium)
                Text("Check that every permission Chapperone needs is still granted.", style = MaterialTheme.typography.bodyMedium)
                OutlinedButton(onClick = { showPermissions = true }, modifier = Modifier.fillMaxWidth()) { Text("Review permissions") }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Offline PIN", style = MaterialTheme.typography.titleMedium)
                Text(if (hasPin) "A PIN is configured on this device." else "No PIN configured. Parents can still use an online code.", style = MaterialTheme.typography.bodyMedium)
                OutlinedButton(onClick = { showPinSetup = true }, modifier = Modifier.fillMaxWidth()) { Text(if (hasPin) "Change PIN" else "Set a PIN") }
                if (hasPin) {
                    TextButton(
                        onClick = {
                            AppGraph.protection.clearPin()
                            hasPin = false
                            message = "PIN removed"
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Remove PIN") }
                }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Sync", style = MaterialTheme.typography.titleMedium)
                Text("Fetch the latest configuration from the parents dashboard right now.", style = MaterialTheme.typography.bodyMedium)
                OutlinedButton(
                    enabled = !syncing,
                    onClick = {
                        syncing = true
                        message = null
                        scope.launch {
                            val ok = AppGraph.sync.heartbeat("manual", force = true)
                            AppGraph.sync.syncApps(force = true)
                            syncing = false
                            message = if (ok) "Synced with the server" else "Sync failed, check the connection"
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text(if (syncing) "Syncing…" else "Force sync") }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Unlink this device", style = MaterialTheme.typography.titleMedium)
                Text(
                    "To remove Chapperone from this device, delete the device in the parents dashboard. The app will then clear its data, stop all protections and return to the pairing screen automatically. Afterwards you can uninstall it like any other app.",
                    style = MaterialTheme.typography.bodyMedium
                )
            }
        }

        if (message != null) {
            Text(message.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
        }

        Button(onClick = onClose, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) { Text("Close parent area") }
    }
}
