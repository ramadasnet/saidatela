package net.ramadasnet.chapperone.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.sync.PairingPayload
import net.ramadasnet.chapperone.ui.components.ErrorText
import net.ramadasnet.chapperone.ui.components.PageScaffold

/**
 * First launch: asks for the 10 character pairing code (typed or scanned) and pairs the device.
 * `prefilled` comes from the deep link or the QR scanner.
 */
@Composable
fun PairingScreen(prefilled: PairingPayload?, onPrefilledConsumed: () -> Unit) {
    val pairing = AppGraph.pairing
    val scope = rememberCoroutineScope()
    var code by rememberSaveable { mutableStateOf("") }
    var apiOverride by rememberSaveable { mutableStateOf<String?>(null) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    var busy by rememberSaveable { mutableStateOf(false) }
    var scanning by rememberSaveable { mutableStateOf(false) }

    // Apply a payload coming from the deep link / QR.
    LaunchedEffect(prefilled) {
        if (prefilled != null) {
            code = prefilled.code
            apiOverride = prefilled.apiBaseUrl
            error = null
            onPrefilledConsumed()
        }
    }

    /** Runs the pairing request. */
    fun submit() {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            val result = pairing.pair(code, apiOverride)
            busy = false
            if (result.isFailure) error = result.exceptionOrNull()?.message ?: "Pairing failed"
        }
    }

    if (scanning) {
        QrScannerScreen(
            onResult = { raw ->
                val payload = pairing.parsePayload(raw)
                scanning = false
                if (payload != null) {
                    code = payload.code
                    apiOverride = payload.apiBaseUrl
                    error = null
                    submit()
                } else {
                    error = "This QR code is not a Chapperone pairing code"
                }
            },
            onCancel = { scanning = false }
        )
        return
    }

    PageScaffold(title = "Pair this device", subtitle = "Enter the 10 character code shown in the parents dashboard, or scan its QR code.") {
        OutlinedTextField(
            value = code,
            onValueChange = { code = pairing.normalizeCode(it); error = null },
            label = { Text("Pairing code") },
            singleLine = true,
            enabled = !busy,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters),
            supportingText = { Text("${code.length}/10") },
            modifier = Modifier.fillMaxWidth()
        )
        if (apiOverride != null) {
            Text(text = "Server: $apiOverride", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        ErrorText(error)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = { scanning = true }, enabled = !busy, modifier = Modifier.weight(1f)) { Text("Scan QR") }
            Button(onClick = { submit() }, enabled = !busy && pairing.isValidCode(code), modifier = Modifier.weight(1f)) {
                Text(if (busy) "Pairing…" else "Pair")
            }
        }
    }
}
