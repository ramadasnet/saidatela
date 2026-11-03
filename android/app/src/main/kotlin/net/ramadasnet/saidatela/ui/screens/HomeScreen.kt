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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.delay
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.R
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
    val childName = current?.device?.childName?.takeIf { it.isNotBlank() }
    val protection = current?.protection
    val title = if (childName != null) stringResource(R.string.home_title, childName) else stringResource(R.string.home_title_anonymous)

    PageScaffold(title = title, subtitle = current?.device?.name?.let { stringResource(R.string.home_device, it) }) {
        if (protectionIncomplete) {
            Card(colors = CardDefaults.cardColors(containerColor = BrandAmber.copy(alpha = 0.15f)), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(stringResource(R.string.notification_incomplete_title), style = MaterialTheme.typography.titleMedium)
                    Text(stringResource(R.string.home_incomplete_text), style = MaterialTheme.typography.bodyMedium)
                    Button(onClick = onFixPermissions) { Text(stringResource(R.string.home_fix_permissions)) }
                }
            }
        }

        InfoCard(title = stringResource(R.string.home_time_left), value = allowance?.let { formatDuration(it.remainingSeconds) } ?: "…") {
            val used = allowance?.usedSeconds
            val limit = allowance?.limitSeconds
            if (used != null) {
                val extra = allowance?.extraSeconds ?: 0
                val usedText = formatDuration(used)
                val totalText = formatDuration(limit?.let { it + extra })
                Text(
                    text = if (extra > 0) stringResource(R.string.home_used_with_extra, usedText, totalText, formatDuration(extra)) else stringResource(R.string.home_used, usedText, totalText),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (allowance?.holiday == true) {
                Text(stringResource(R.string.home_holiday), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            }
        }

        InfoCard(title = stringResource(R.string.home_allowed_hours), value = allowance?.window?.let { stringResource(R.string.time_range, formatClock(it.start), formatClock(it.end)) } ?: stringResource(R.string.home_any_time)) {
            current?.let { s ->
                val now = TimeRules.now(s.timezone)
                val activeSchedules = TimeRules.activeSchedules(s.config, now)
                if (activeSchedules.isNotEmpty()) {
                    Text(stringResource(R.string.home_active_schedule, activeSchedules.joinToString { it.name.ifBlank { it.id } }), style = MaterialTheme.typography.bodyMedium)
                }
            }
        }

        InfoCard(
            title = stringResource(R.string.home_protection),
            value = when {
                protection == null -> "…"
                protection.active && protectionIncomplete -> stringResource(R.string.home_protection_incomplete)
                protection.active -> stringResource(R.string.home_protection_active)
                protection.reactivateAt != null -> stringResource(R.string.home_protection_paused_until, formatReactivation(protection.reactivateAt, current?.timezone ?: "UTC"))
                else -> stringResource(R.string.home_protection_paused)
            },
            valueColor = if (protection?.active == true && !protectionIncomplete) BrandGreen else BrandAmber
        ) { }

        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
            OutlinedButton(onClick = { showUnlock = true }, modifier = Modifier.weight(1f)) {
                Icon(Icons.Filled.Lock, contentDescription = null)
                Text(stringResource(R.string.parent_area_title), modifier = Modifier.padding(start = 8.dp))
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

/** Formats a reactivation timestamp as a short clock time of the device locale, in the family timezone. */
private fun formatReactivation(iso: String, timezone: String): String {
    val instant = TimeRules.parseInstant(iso) ?: return iso
    return clockFormatter().format(TimeRules.now(timezone, instant))
}

/** Formats an "HH:MM" window bound in the device locale ("24:00" shows as midnight), keeping invalid values as is. */
private fun formatClock(value: String): String {
    val time = TimeRules.parseClock(value) ?: return value
    return clockFormatter().format(if (time == LocalTime.MAX) LocalTime.MIDNIGHT else time)
}

/** Short localized time format ("8:00 PM", "20:00"...) of the current default locale. */
private fun clockFormatter(): DateTimeFormatter = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)
