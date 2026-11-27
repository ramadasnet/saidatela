package net.ramadasnet.saidatela.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.sync.ProtectionManager

/**
 * Dialog opening the guardian area: a guardian code (verified offline) pauses protection for the chosen duration.
 * `onUnlock` may fail with a localized message.
 */
@Composable
fun UnlockDialog(
    digits: Int,
    onDismiss: () -> Unit,
    onUnlock: suspend (code: String, reactivateAfterMinutes: Int) -> Result<Unit>,
    onUnlocked: () -> Unit
) {
    var code by remember { mutableStateOf("") }
    var minutes by remember { mutableIntStateOf(ProtectionManager.DEFAULT_PAUSE_MINUTES) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val unlockFailed = stringResource(R.string.unlock_failed)

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(stringResource(R.string.parent_area_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                GuardianCodeFields(
                    code = code,
                    onCodeChange = { code = it; error = null },
                    minutes = minutes,
                    onMinutesChange = { minutes = it },
                    digits = digits,
                    enabled = !busy
                )
                AlertMessage(error)
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && code.length == digits,
                onClick = {
                    busy = true
                    scope.launch {
                        val result = onUnlock(code, minutes)
                        busy = false
                        if (result.isSuccess) onUnlocked() else error = result.exceptionOrNull()?.message ?: unlockFailed
                    }
                }
            ) { Text(stringResource(if (busy) R.string.action_checking else R.string.unlock_submit)) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) { Text(stringResource(R.string.action_cancel)) }
        }
    )
}

/**
 * Guardian code input (digits only, at most `digits` characters) plus the "Pause protection for" choice
 * (10 min, 1 h, 24 h). Shared by the guardian area dialog and the blocked screen.
 */
@Composable
fun GuardianCodeFields(code: String, onCodeChange: (String) -> Unit, minutes: Int, onMinutesChange: (Int) -> Unit, digits: Int, enabled: Boolean) {
    OutlinedTextField(
        value = code,
        onValueChange = { onCodeChange(it.filter { c -> c in '0'..'9' }.take(digits)) },
        label = { Text(stringResource(R.string.guardian_code_label)) },
        supportingText = { Text(stringResource(R.string.guardian_code_hint)) },
        singleLine = true,
        enabled = enabled,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, autoCorrectEnabled = false),
        modifier = Modifier.fillMaxWidth()
    )
    Text(stringResource(R.string.unlock_pause_for), style = MaterialTheme.typography.bodyMedium)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        ProtectionManager.PAUSE_MINUTES.forEach { choice ->
            FilterChip(
                selected = minutes == choice,
                onClick = { onMinutesChange(choice) },
                enabled = enabled,
                label = { Text(if (choice < 60) stringResource(R.string.duration_minutes, choice) else stringResource(R.string.duration_hours, choice / 60)) }
            )
        }
    }
}
