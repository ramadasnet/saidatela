package net.ramadasnet.saidatela.ui.screens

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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.sync.PairingPayload
import net.ramadasnet.saidatela.ui.components.AlertMessage
import net.ramadasnet.saidatela.ui.components.PageScaffold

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
    val pairingFailed = stringResource(R.string.pairing_failed)
    val invalidQr = stringResource(R.string.pairing_invalid_qr)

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
            if (result.isFailure) error = result.exceptionOrNull()?.message ?: pairingFailed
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
                    error = invalidQr
                }
            },
            onCancel = { scanning = false }
        )
        return
    }

    PageScaffold(title = stringResource(R.string.pairing_title), subtitle = stringResource(R.string.pairing_subtitle)) {
        OutlinedTextField(
            value = code,
            onValueChange = { code = pairing.normalizeCode(it); error = null },
            label = { Text(stringResource(R.string.pairing_code_label)) },
            singleLine = true,
            enabled = !busy,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters),
            supportingText = { Text("${code.length}/10") },
            modifier = Modifier.fillMaxWidth()
        )
        if (apiOverride != null) {
            Text(text = stringResource(R.string.pairing_server, apiOverride.orEmpty()), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = { scanning = true }, enabled = !busy, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.pairing_scan)) }
            Button(onClick = { submit() }, enabled = !busy && pairing.isValidCode(code), modifier = Modifier.weight(1f)) {
                Text(stringResource(if (busy) R.string.pairing_busy else R.string.pairing_submit))
            }
        }
        AlertMessage(error)
    }
}
