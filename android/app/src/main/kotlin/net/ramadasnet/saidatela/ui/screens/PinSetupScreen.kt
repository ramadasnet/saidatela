package net.ramadasnet.saidatela.ui.screens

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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.domain.PinHasher
import net.ramadasnet.saidatela.ui.components.AlertMessage
import net.ramadasnet.saidatela.ui.components.PageScaffold

/**
 * Optional offline PIN (4 to 8 digits). Used during onboarding (skippable) and from the parent area to change it.
 */
@Composable
fun PinSetupScreen(title: String = stringResource(R.string.pin_title), allowSkip: Boolean = true, onDone: () -> Unit) {
    var pin by rememberSaveable { mutableStateOf("") }
    var confirm by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<Int?>(null) }

    PageScaffold(
        title = title,
        subtitle = stringResource(R.string.pin_subtitle)
    ) {
        OutlinedTextField(
            value = pin,
            onValueChange = { pin = it.filter { c -> c.isDigit() }.take(8); error = null },
            label = { Text(stringResource(R.string.pin_label_digits)) },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            value = confirm,
            onValueChange = { confirm = it.filter { c -> c.isDigit() }.take(8); error = null },
            label = { Text(stringResource(R.string.pin_confirm)) },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            modifier = Modifier.fillMaxWidth()
        )
        Button(
            onClick = {
                when {
                    !PinHasher.isValidPin(pin) -> error = R.string.pin_error_invalid
                    pin != confirm -> error = R.string.pin_error_mismatch
                    !AppGraph.protection.setPin(pin) -> error = R.string.pin_error_save
                    else -> onDone()
                }
            },
            enabled = pin.isNotBlank() && confirm.isNotBlank(),
            modifier = Modifier.fillMaxWidth()
        ) { Text(stringResource(R.string.pin_save)) }
        AlertMessage(error?.let { stringResource(it) })
        if (allowSkip) {
            TextButton(onClick = onDone, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.pin_skip)) }
        }
    }
}
