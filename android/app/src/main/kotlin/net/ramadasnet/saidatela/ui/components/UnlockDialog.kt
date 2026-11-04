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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.ramadasnet.saidatela.R

/** How the parent area was unlocked. */
enum class UnlockMethod {
    PIN,
    CODE
}

/**
 * Dialog asking for the offline PIN or an online deactivation code. `onVerifyPin` runs locally; `onVerifyCode`
 * talks to the server and may fail with a message. The code path offers the auto reactivation presets of
 * REQUIREMENTS.md (10 min, 1 hour, 24 hours, never) like the blocked screen.
 */
@Composable
fun UnlockDialog(
    hasPin: Boolean,
    onDismiss: () -> Unit,
    onVerifyPin: (String) -> Boolean,
    onVerifyCode: suspend (code: String, reactivateAfterMinutes: Int?) -> Result<Unit>,
    onUnlocked: (UnlockMethod) -> Unit
) {
    var usePin by remember { mutableStateOf(hasPin) }
    var value by remember { mutableStateOf("") }
    var minutes by remember { mutableStateOf<Int?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val wrongPin = stringResource(R.string.error_wrong_pin)
    val invalidCode = stringResource(R.string.error_invalid_code)

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(stringResource(R.string.parent_area_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (hasPin) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = usePin, onClick = { usePin = true; value = ""; error = null }, label = { Text(stringResource(R.string.pin_label)) })
                        FilterChip(selected = !usePin, onClick = { usePin = false; value = ""; error = null }, label = { Text(stringResource(R.string.unlock_online_code)) })
                    }
                }
                if (usePin) {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.filter { c -> c.isDigit() }.take(8); error = null },
                        label = { Text(stringResource(R.string.pin_label)) },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        modifier = Modifier.fillMaxWidth()
                    )
                } else {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.uppercase().filter { c -> c.isLetterOrDigit() }.take(10); error = null },
                        label = { Text(stringResource(R.string.unlock_code_label)) },
                        supportingText = { Text(stringResource(R.string.unlock_code_hint)) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text(stringResource(R.string.unlock_resume_after), style = MaterialTheme.typography.bodyMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = minutes == 10, onClick = { minutes = 10 }, label = { Text(stringResource(R.string.duration_minutes, 10)) })
                        FilterChip(selected = minutes == 60, onClick = { minutes = 60 }, label = { Text(stringResource(R.string.duration_hours, 1)) })
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = minutes == 1440, onClick = { minutes = 1440 }, label = { Text(stringResource(R.string.duration_hours, 24)) })
                        FilterChip(selected = minutes == null, onClick = { minutes = null }, label = { Text(stringResource(R.string.duration_never)) })
                    }
                }
                AlertMessage(error)
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && value.isNotBlank(),
                onClick = {
                    if (usePin) {
                        if (onVerifyPin(value)) onUnlocked(UnlockMethod.PIN) else error = wrongPin
                    } else {
                        busy = true
                        scope.launch {
                            val result = onVerifyCode(value, minutes)
                            busy = false
                            if (result.isSuccess) onUnlocked(UnlockMethod.CODE) else error = result.exceptionOrNull()?.message ?: invalidCode
                        }
                    }
                }
            ) { Text(stringResource(if (busy) R.string.action_checking else R.string.unlock_submit)) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) { Text(stringResource(R.string.action_cancel)) }
        }
    )
}
