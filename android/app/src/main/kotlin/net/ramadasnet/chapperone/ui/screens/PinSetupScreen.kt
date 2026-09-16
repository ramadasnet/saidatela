package net.ramadasnet.chapperone.ui.screens

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.domain.PinHasher
import net.ramadasnet.chapperone.ui.components.ErrorText
import net.ramadasnet.chapperone.ui.components.PageScaffold

/**
 * Optional offline PIN (4 to 8 digits). Used during onboarding (skippable) and from the parent area to change it.
 */
@Composable
fun PinSetupScreen(title: String = "Offline PIN", allowSkip: Boolean = true, onDone: () -> Unit) {
    var pin by rememberSaveable { mutableStateOf("") }
    var confirm by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<String?>(null) }

    PageScaffold(
        title = title,
        subtitle = "Parents can use this PIN to pause the protection when the device is offline. It is optional and only stored on this device as a hash."
    ) {
        OutlinedTextField(
            value = pin,
            onValueChange = { pin = it.filter { c -> c.isDigit() }.take(8); error = null },
            label = { Text("PIN (4-8 digits)") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            value = confirm,
            onValueChange = { confirm = it.filter { c -> c.isDigit() }.take(8); error = null },
            label = { Text("Confirm PIN") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            modifier = Modifier.fillMaxWidth()
        )
        ErrorText(error)
        Button(
            onClick = {
                when {
                    !PinHasher.isValidPin(pin) -> error = "The PIN must have 4 to 8 digits"
                    pin != confirm -> error = "The PINs do not match"
                    !AppGraph.protection.setPin(pin) -> error = "Could not save the PIN"
                    else -> onDone()
                }
            },
            enabled = pin.isNotBlank() && confirm.isNotBlank(),
            modifier = Modifier.fillMaxWidth()
        ) { Text("Save PIN") }
        if (allowSkip) {
            TextButton(onClick = onDone, modifier = Modifier.fillMaxWidth()) { Text("Skip for now") }
        }
    }
}
