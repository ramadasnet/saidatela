package net.ramadasnet.saidatela.ui.screens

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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.ui.components.AlertMessage
import net.ramadasnet.saidatela.ui.components.PageScaffold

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
    var message by rememberSaveable { mutableStateOf<Int?>(null) }
    var syncing by rememberSaveable { mutableStateOf(false) }

    if (showPermissions) {
        PermissionsScreen(onDone = { showPermissions = false }, onBack = { showPermissions = false })
        return
    }
    if (showPinSetup) {
        PinSetupScreen(title = stringResource(if (hasPin) R.string.pin_change else R.string.pin_set), allowSkip = false, onDone = {
            hasPin = AppGraph.protection.hasPin
            showPinSetup = false
        })
        return
    }

    PageScaffold(title = stringResource(R.string.parent_area_title), subtitle = stringResource(R.string.parent_area_subtitle)) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.permissions_title), style = MaterialTheme.typography.titleMedium)
                Text(stringResource(R.string.parent_permissions_text), style = MaterialTheme.typography.bodyMedium)
                OutlinedButton(onClick = { showPermissions = true }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.parent_permissions_review)) }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.pin_title), style = MaterialTheme.typography.titleMedium)
                Text(stringResource(if (hasPin) R.string.parent_pin_configured else R.string.parent_pin_none), style = MaterialTheme.typography.bodyMedium)
                OutlinedButton(onClick = { showPinSetup = true }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(if (hasPin) R.string.pin_change else R.string.pin_set)) }
                if (hasPin) {
                    TextButton(
                        onClick = {
                            AppGraph.protection.clearPin()
                            hasPin = false
                            message = R.string.pin_removed
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(stringResource(R.string.pin_remove)) }
                }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.parent_sync_title), style = MaterialTheme.typography.titleMedium)
                Text(stringResource(R.string.parent_sync_text), style = MaterialTheme.typography.bodyMedium)
                OutlinedButton(
                    enabled = !syncing,
                    onClick = {
                        syncing = true
                        message = null
                        scope.launch {
                            val ok = AppGraph.sync.heartbeat("manual", force = true)
                            AppGraph.sync.syncApps(force = true)
                            syncing = false
                            message = if (ok) R.string.parent_sync_ok else R.string.parent_sync_failed
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text(stringResource(if (syncing) R.string.parent_sync_busy else R.string.parent_sync_force)) }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.parent_unlink_title), style = MaterialTheme.typography.titleMedium)
                Text(
                    stringResource(R.string.parent_unlink_text),
                    style = MaterialTheme.typography.bodyMedium
                )
            }
        }

        message?.let {
            if (it == R.string.parent_sync_failed) {
                AlertMessage(stringResource(it))
            } else {
                Text(stringResource(it), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
            }
        }

        Button(onClick = onClose, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) { Text(stringResource(R.string.parent_area_close)) }
    }
}
