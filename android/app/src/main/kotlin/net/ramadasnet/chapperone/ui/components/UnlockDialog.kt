package net.ramadasnet.chapperone.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** How the parent area was unlocked. */
enum class UnlockMethod {
    PIN,
    CODE
}

/**
 * Dialog asking for the offline PIN or an online deactivation code. `onVerifyPin` runs locally; `onVerifyCode`
 * talks to the server and may fail with a message.
 */
@Composable
fun UnlockDialog(
    hasPin: Boolean,
    onDismiss: () -> Unit,
    onVerifyPin: (String) -> Boolean,
    onVerifyCode: suspend (String) -> Result<Unit>,
    onUnlocked: (UnlockMethod) -> Unit
) {
    var usePin by remember { mutableStateOf(hasPin) }
    var value by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Parent area") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (hasPin) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = usePin, onClick = { usePin = true; value = ""; error = null }, label = { Text("PIN") })
                        FilterChip(selected = !usePin, onClick = { usePin = false; value = ""; error = null }, label = { Text("Online code") })
                    }
                }
                if (usePin) {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.filter { c -> c.isDigit() }.take(8); error = null },
                        label = { Text("PIN") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        modifier = Modifier.fillMaxWidth()
                    )
                } else {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.uppercase().filter { c -> c.isLetterOrDigit() }.take(10); error = null },
                        label = { Text("Deactivation code") },
                        supportingText = { Text("Generate it in the parents dashboard. Protection pauses for 10 minutes while the parent area is open.") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                ErrorText(error)
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && value.isNotBlank(),
                onClick = {
                    if (usePin) {
                        if (onVerifyPin(value)) onUnlocked(UnlockMethod.PIN) else error = "Wrong PIN"
                    } else {
                        busy = true
                        scope.launch {
                            val result = onVerifyCode(value)
                            busy = false
                            if (result.isSuccess) onUnlocked(UnlockMethod.CODE) else error = result.exceptionOrNull()?.message ?: "Invalid code"
                        }
                    }
                }
            ) { Text(if (busy) "Checking…" else "Unlock") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") }
        }
    )
}
