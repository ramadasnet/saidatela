package net.ramadasnet.saidatela.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.domain.AllowanceCalculator
import net.ramadasnet.saidatela.domain.TimeRules
import net.ramadasnet.saidatela.ui.components.PageScaffold
import net.ramadasnet.saidatela.ui.components.UnlockDialog
import net.ramadasnet.saidatela.ui.components.UnlockMethod
import net.ramadasnet.saidatela.ui.components.formatDuration
import net.ramadasnet.saidatela.ui.theme.BrandAmber
import net.ramadasnet.saidatela.ui.theme.BrandGreen

/**
 * Child home screen: name, remaining time, allowed hours, protection status and the locked parent area entry.
 * `protectionIncomplete` shows a banner with a shortcut to the permissions screen.
 */
@Composable
fun HomeScreen(protectionIncomplete: Boolean, onFixPermissions: () -> Unit, onParentAreaUnlocked: (UnlockMethod) -> Unit) {
    val state by AppGraph.stateStore.state.collectAsStateWithLifecycle()
    var allowance by remember { mutableStateOf<AllowanceCalculator.Effective?>(null) }
    var showUnlock by remember { mutableStateOf(false) }

    // Refresh the remaining time every second while the screen is visible.
    LaunchedEffect(state) {
        while (true) {
            allowance = AppGraph.enforcement.effectiveAllowance()
            delay(1_000L)
        }
    }

    val current = state
    val childName = current?.device?.childName?.takeIf { it.isNotBlank() } ?: "there"
    val protection = current?.protection

    PageScaffold(title = "Hi $childName!", subtitle = current?.device?.name?.let { "This device: $it" }) {
        if (protectionIncomplete) {
            Card(colors = CardDefaults.cardColors(containerColor = BrandAmber.copy(alpha = 0.15f)), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Protection incomplete", style = MaterialTheme.typography.titleMedium)
                    Text("A required permission was turned off. Restore it so Saidatela can keep protecting this device.", style = MaterialTheme.typography.bodyMedium)
                    Button(onClick = onFixPermissions) { Text("Fix permissions") }
                }
            }
        }

        InfoCard(title = "Time left today", value = allowance?.let { formatDuration(it.remainingSeconds) } ?: "…") {
            val used = allowance?.usedSeconds
            val limit = allowance?.limitSeconds
            if (used != null) {
                val extra = allowance?.extraSeconds ?: 0
                Text(
                    text = "Used ${formatDuration(used)} of ${formatDuration(limit?.let { it + extra })}" + if (extra > 0) " (includes ${formatDuration(extra)} extra)" else "",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (allowance?.holiday == true) {
                Text("Holiday mode", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            }
        }

        InfoCard(title = "Allowed hours today", value = allowance?.window?.let { "${it.start} - ${it.end}" } ?: "Any time") {
            current?.let { s ->
                val now = TimeRules.now(s.timezone)
                val activeSchedules = TimeRules.activeSchedules(s.config, now)
                if (activeSchedules.isNotEmpty()) {
                    Text("Active schedule: ${activeSchedules.joinToString { it.name.ifBlank { it.id } }}", style = MaterialTheme.typography.bodyMedium)
                }
            }
        }

        InfoCard(
            title = "Protection",
            value = when {
                protection == null -> "…"
                protection.active && protectionIncomplete -> "Incomplete"
                protection.active -> "Active"
                protection.reactivateAt != null -> "Paused until ${formatReactivation(protection.reactivateAt, current?.timezone ?: "UTC")}"
                else -> "Paused"
            },
            valueColor = if (protection?.active == true && !protectionIncomplete) BrandGreen else BrandAmber
        ) { }

        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
            OutlinedButton(onClick = { showUnlock = true }, modifier = Modifier.weight(1f)) {
                Icon(Icons.Filled.Lock, contentDescription = null)
                Text("  Parent area")
            }
        }
    }

    if (showUnlock) {
        UnlockDialog(
            hasPin = AppGraph.protection.hasPin,
            onDismiss = { showUnlock = false },
            onVerifyPin = { pin -> AppGraph.protection.verifyPin(pin) },
            onVerifyCode = { code, minutes -> AppGraph.protection.disableWithCode(code, reactivateAfterMinutes = minutes) },
            onUnlocked = { method ->
                showUnlock = false
                onParentAreaUnlocked(method)
            }
        )
    }
}

/** Card with a title, a big value and optional details. */
@Composable
private fun InfoCard(title: String, value: String, valueColor: Color = MaterialTheme.colorScheme.onSurface, details: @Composable () -> Unit) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(value, style = MaterialTheme.typography.headlineSmall, color = valueColor)
            details()
        }
    }
}

/** Formats a reactivation timestamp as a local clock time in the family timezone. */
private fun formatReactivation(iso: String, timezone: String): String {
    val instant = TimeRules.parseInstant(iso) ?: return iso
    val local = TimeRules.now(timezone, instant)
    return "%02d:%02d".format(local.hour, local.minute)
}
