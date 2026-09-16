package net.ramadasnet.chapperone.ui.screens

import android.content.Context
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.system.PermissionKind
import net.ramadasnet.chapperone.system.PermissionStatus
import net.ramadasnet.chapperone.ui.components.PageScaffold
import net.ramadasnet.chapperone.ui.theme.BrandAmber
import net.ramadasnet.chapperone.ui.theme.BrandGreen

/**
 * Walks the parent through every permission with an explanation and a button opening the right Settings screen.
 * Re-checks on resume. `onDone` is enabled once the required permissions are granted; `onBack` is optional.
 */
@Composable
fun PermissionsScreen(onDone: () -> Unit, onBack: (() -> Unit)? = null) {
    val context = LocalContext.current
    val checker = AppGraph.permissions
    val nextDns = AppGraph.stateStore.current?.config?.nextDns
    val nextDnsEnabled = nextDns != null && nextDns.enabled && !nextDns.code.isNullOrBlank()
    var items by remember { mutableStateOf(checker.all(nextDnsEnabled)) }

    /** Reloads the statuses. */
    fun refresh() {
        items = checker.all(nextDnsEnabled)
        AppGraph.enforcement.refreshPermissions()
    }

    LifecycleResumeEffect(Unit) {
        refresh()
        onPauseOrDispose { }
    }

    val runtimeLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { refresh() }
    val activityLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { refresh() }

    /** Opens the right flow for a permission. Settings screens about Chapperone are allowed during the grace period. */
    fun request(item: PermissionStatus) {
        AppGraph.settingsGuard.grantGrace()
        when (item.kind) {
            PermissionKind.RUNTIME -> if (item.runtimePermissions.isNotEmpty()) runtimeLauncher.launch(item.runtimePermissions.toTypedArray()) else openSettings(context, checker.settingsIntent(item.id))
            PermissionKind.VPN_CONSENT -> {
                val consent = checker.vpnConsentIntent()
                if (consent != null) activityLauncher.launch(consent) else refresh()
            }
            PermissionKind.SETTINGS -> openSettings(context, checker.settingsIntent(item.id))
        }
    }

    val requiredMissing = items.any { it.required && !it.granted }

    PageScaffold(title = "Permissions", subtitle = "Chapperone needs these permissions to protect the device. Required ones are marked; the others improve the experience.") {
        items.forEach { item ->
            PermissionCard(item = item, onRequest = { request(item) })
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
            if (requiredMissing) {
                Text(text = "Grant all required permissions to continue.", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
            }
            Button(onClick = onDone, enabled = !requiredMissing, modifier = Modifier.fillMaxWidth()) { Text("Continue") }
            if (onBack != null) {
                TextButton(onClick = onBack, modifier = Modifier.fillMaxWidth()) { Text("Back") }
            }
        }
    }
}

/** One permission row with status icon, explanation and action button. */
@Composable
private fun PermissionCard(item: PermissionStatus, onRequest: () -> Unit) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Icon(
                imageVector = if (item.granted) Icons.Filled.CheckCircle else Icons.Filled.Warning,
                contentDescription = if (item.granted) "Granted" else "Missing",
                tint = if (item.granted) BrandGreen else BrandAmber,
                modifier = Modifier.size(28.dp)
            )
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(text = item.title + if (item.required) " (required)" else "", style = MaterialTheme.typography.titleMedium)
                Text(text = item.description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (!item.granted) {
                OutlinedButton(onClick = onRequest) { Text("Grant") }
            }
        }
    }
}

/** Starts a settings intent, ignoring devices that lack the screen. */
private fun openSettings(context: Context, intent: Intent) {
    try {
        context.startActivity(intent)
    } catch (error: Exception) {
        // Some OEM builds do not expose the screen: nothing else we can do here.
    }
}
