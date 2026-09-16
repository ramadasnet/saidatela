package net.ramadasnet.chapperone.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.R
import net.ramadasnet.chapperone.domain.BlockReason
import net.ramadasnet.chapperone.ui.theme.BrandNavy

/** Which hidden form is visible on the blocked screen. */
private enum class UnlockForm {
    NONE,
    PIN,
    CODE
}

/**
 * Full screen "Blocked" view. Tapping the title 5 times within 2 seconds reveals the offline PIN form (when a PIN
 * exists) and the online code flow. `onOpenApp` is shown for the "protection incomplete" reason.
 */
@Composable
fun BlockedScreen(
    reason: BlockReason,
    hasPin: Boolean,
    onPinUnlock: suspend (pin: String, reactivateAfterMinutes: Int) -> Result<Unit>,
    onCodeUnlock: suspend (code: String, reactivateAfterMinutes: Int?) -> Result<Unit>,
    onOpenApp: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val tapTimes = remember { ArrayDeque<Long>() }
    var form by remember { mutableStateOf(UnlockForm.NONE) }
    var revealed by remember { mutableStateOf(false) }
    var value by remember { mutableStateOf("") }
    var minutes by remember { mutableStateOf<Int?>(if (hasPin) 10 else null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    /** Counts taps on the title: 5 within 2 seconds reveals the parent controls. */
    fun onTitleTap() {
        val now = System.currentTimeMillis()
        tapTimes.addLast(now)
        while (tapTimes.isNotEmpty() && now - tapTimes.first() > 2_000L) tapTimes.removeFirst()
        if (tapTimes.size >= 5) {
            tapTimes.clear()
            revealed = true
            form = if (hasPin) UnlockForm.PIN else UnlockForm.CODE
            minutes = if (hasPin) 10 else null
        }
    }

    /** Submits the visible form. */
    fun submit() {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            val result = when (form) {
                UnlockForm.PIN -> onPinUnlock(value, minutes ?: 10)
                UnlockForm.CODE -> onCodeUnlock(value, minutes)
                UnlockForm.NONE -> Result.failure(IllegalStateException("Nothing to submit"))
            }
            busy = false
            if (result.isFailure) error = result.exceptionOrNull()?.message ?: "Could not unlock"
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(BrandNavy)
            .verticalScroll(rememberScrollState())
            .padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Column(modifier = Modifier.widthIn(max = 480.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text(
                text = stringResource(R.string.blocked_title),
                color = Color.White,
                fontSize = 48.sp,
                style = MaterialTheme.typography.displayMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().clickable(onClick = { onTitleTap() })
            )
            Text(
                text = stringResource(reasonText(reason)),
                color = Color.White.copy(alpha = 0.85f),
                style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center
            )

            if (reason == BlockReason.PROTECTION_INCOMPLETE) {
                Button(onClick = onOpenApp) { Text("Open Chapperone to restore it") }
            }

            if (revealed) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (hasPin) {
                        FilterChip(selected = form == UnlockForm.PIN, onClick = { form = UnlockForm.PIN; value = ""; error = null; minutes = 10 }, label = { Text("Offline PIN") })
                    }
                    FilterChip(selected = form == UnlockForm.CODE, onClick = { form = UnlockForm.CODE; value = ""; error = null; minutes = null }, label = { Text("Online code") })
                }

                if (form == UnlockForm.PIN) {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.filter { c -> c.isDigit() }.take(8); error = null },
                        label = { Text("PIN", color = Color.White) },
                        singleLine = true,
                        enabled = !busy,
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text("Protection resumes automatically after:", color = Color.White, style = MaterialTheme.typography.bodyMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = minutes == 10, onClick = { minutes = 10 }, label = { Text("10 minutes") })
                        FilterChip(selected = minutes == 60, onClick = { minutes = 60 }, label = { Text("1 hour") })
                    }
                } else if (form == UnlockForm.CODE) {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.uppercase().filter { c -> c.isLetterOrDigit() }.take(10); error = null },
                        label = { Text("Deactivation code", color = Color.White) },
                        singleLine = true,
                        enabled = !busy,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text("Resume protection automatically after:", color = Color.White, style = MaterialTheme.typography.bodyMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        FilterChip(selected = minutes == 10, onClick = { minutes = 10 }, label = { Text("10 min") })
                        FilterChip(selected = minutes == 60, onClick = { minutes = 60 }, label = { Text("1 h") })
                        FilterChip(selected = minutes == 1440, onClick = { minutes = 1440 }, label = { Text("24 h") })
                        FilterChip(selected = minutes == null, onClick = { minutes = null }, label = { Text("Never") })
                    }
                }

                if (error != null) {
                    Text(error.orEmpty(), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
                }

                Button(onClick = { submit() }, enabled = !busy && value.isNotBlank() && form != UnlockForm.NONE, modifier = Modifier.fillMaxWidth()) {
                    Text(if (busy) "Checking…" else "Pause protection")
                }
                TextButton(onClick = { revealed = false; form = UnlockForm.NONE; value = ""; error = null }) {
                    Text("Hide", color = Color.White)
                }
            }
        }
    }
}

/** String resource for a block reason. */
private fun reasonText(reason: BlockReason): Int = when (reason) {
    BlockReason.OUTSIDE_WINDOW -> R.string.blocked_reason_outside_window
    BlockReason.SCHEDULE -> R.string.blocked_reason_schedule
    BlockReason.APP_BLOCKED -> R.string.blocked_reason_app_blocked
    BlockReason.SETTINGS_BLOCKED -> R.string.blocked_reason_settings
    BlockReason.STORE_BLOCKED -> R.string.blocked_reason_store
    BlockReason.TIME_UP -> R.string.blocked_reason_time_up
    BlockReason.PROTECTED_SCREEN -> R.string.blocked_reason_protected
    BlockReason.PROTECTION_INCOMPLETE -> R.string.blocked_reason_incomplete
}
