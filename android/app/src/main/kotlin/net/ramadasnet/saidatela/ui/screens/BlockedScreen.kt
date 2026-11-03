package net.ramadasnet.saidatela.ui.screens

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
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.domain.BlockReason
import net.ramadasnet.saidatela.ui.theme.BrandNavy

/** Which hidden form is visible on the blocked screen. */
private enum class UnlockForm {
    NONE,
    PIN,
    CODE
}

/**
 * Full screen "Blocked" view. Tapping the title 5 times within 2 seconds reveals the offline PIN form (when a PIN
 * exists) and the online code flow. `onOpenApp` is shown for the "protection incomplete" reason.
 * When the allowance is exhausted (`TIME_UP`), `onRequestTime` offers "Ask parents for more time": the parents
 * receive an email with one-click approve / deny links and the request can only be decided once.
 */
@Composable
fun BlockedScreen(
    reason: BlockReason,
    hasPin: Boolean,
    onPinUnlock: suspend (pin: String, reactivateAfterMinutes: Int) -> Result<Unit>,
    onCodeUnlock: suspend (code: String, reactivateAfterMinutes: Int?) -> Result<Unit>,
    onOpenApp: () -> Unit,
    presets: List<Int> = emptyList(),
    onRequestTime: (suspend (minutes: Int) -> Result<String>)? = null,
    onRefreshRequest: (suspend () -> Result<String?>)? = null
) {
    val scope = rememberCoroutineScope()
    val tapTimes = remember { ArrayDeque<Long>() }
    var form by remember { mutableStateOf(UnlockForm.NONE) }
    var revealed by remember { mutableStateOf(false) }
    var value by remember { mutableStateOf("") }
    var minutes by remember { mutableStateOf<Int?>(if (hasPin) 10 else null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // Extra-time request state (only used when the allowance is exhausted).
    var requestMinutes by remember { mutableStateOf(presets.firstOrNull() ?: 0) }
    var requestStatus by remember { mutableStateOf<String?>(null) }
    var requestBusy by remember { mutableStateOf(false) }
    var requestError by remember { mutableStateOf<String?>(null) }
    val unlockFailed = stringResource(R.string.unlock_failed)
    val sendFailed = stringResource(R.string.time_request_send_failed)
    val refreshFailed = stringResource(R.string.time_request_refresh_failed)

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
            if (result.isFailure) error = result.exceptionOrNull()?.message ?: unlockFailed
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
                Button(onClick = onOpenApp) { Text(stringResource(R.string.blocked_open_app)) }
            }

            if (reason == BlockReason.TIME_UP && onRequestTime != null && presets.isNotEmpty()) {
                TimeRequestSection(
                    presets = presets,
                    selectedMinutes = requestMinutes,
                    onSelectMinutes = { requestMinutes = it; requestError = null },
                    status = requestStatus,
                    busy = requestBusy,
                    error = requestError,
                    onAsk = {
                        requestBusy = true
                        requestError = null
                        scope.launch {
                            val result = onRequestTime(requestMinutes)
                            requestBusy = false
                            if (result.isSuccess) {
                                requestStatus = result.getOrNull()
                            } else {
                                requestError = result.exceptionOrNull()?.message ?: sendFailed
                            }
                        }
                    },
                    onRefresh = onRefreshRequest?.let { refresh ->
                        {
                            requestBusy = true
                            requestError = null
                            scope.launch {
                                val result = refresh()
                                requestBusy = false
                                if (result.isSuccess) {
                                    requestStatus = result.getOrNull()
                                } else {
                                    requestError = result.exceptionOrNull()?.message ?: refreshFailed
                                }
                            }
                        }
                    }
                )
            }

            if (revealed) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (hasPin) {
                        FilterChip(selected = form == UnlockForm.PIN, onClick = { form = UnlockForm.PIN; value = ""; error = null; minutes = 10 }, label = { Text(stringResource(R.string.pin_title)) })
                    }
                    FilterChip(selected = form == UnlockForm.CODE, onClick = { form = UnlockForm.CODE; value = ""; error = null; minutes = null }, label = { Text(stringResource(R.string.unlock_online_code)) })
                }

                if (form == UnlockForm.PIN) {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.filter { c -> c.isDigit() }.take(8); error = null },
                        label = { Text(stringResource(R.string.pin_label), color = Color.White) },
                        singleLine = true,
                        enabled = !busy,
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text(stringResource(R.string.unlock_pin_resumes_after), color = Color.White, style = MaterialTheme.typography.bodyMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = minutes == 10, onClick = { minutes = 10 }, label = { Text(pluralStringResource(R.plurals.duration_minutes_long, 10, 10)) })
                        FilterChip(selected = minutes == 60, onClick = { minutes = 60 }, label = { Text(pluralStringResource(R.plurals.duration_hours_long, 1, 1)) })
                    }
                } else if (form == UnlockForm.CODE) {
                    OutlinedTextField(
                        value = value,
                        onValueChange = { value = it.uppercase().filter { c -> c.isLetterOrDigit() }.take(10); error = null },
                        label = { Text(stringResource(R.string.unlock_code_label), color = Color.White) },
                        singleLine = true,
                        enabled = !busy,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text(stringResource(R.string.unlock_resume_after), color = Color.White, style = MaterialTheme.typography.bodyMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        FilterChip(selected = minutes == 10, onClick = { minutes = 10 }, label = { Text(stringResource(R.string.duration_minutes, 10)) })
                        FilterChip(selected = minutes == 60, onClick = { minutes = 60 }, label = { Text(stringResource(R.string.duration_hours, 1)) })
                        FilterChip(selected = minutes == 1440, onClick = { minutes = 1440 }, label = { Text(stringResource(R.string.duration_hours, 24)) })
                        FilterChip(selected = minutes == null, onClick = { minutes = null }, label = { Text(stringResource(R.string.duration_never)) })
                    }
                }

                if (error != null) {
                    Text(error.orEmpty(), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
                }

                Button(onClick = { submit() }, enabled = !busy && value.isNotBlank() && form != UnlockForm.NONE, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(if (busy) R.string.action_checking else R.string.blocked_pause))
                }
                TextButton(onClick = { revealed = false; form = UnlockForm.NONE; value = ""; error = null }) {
                    Text(stringResource(R.string.blocked_hide), color = Color.White)
                }
            }
        }
    }
}

/** "Ask parents for more time" section, only shown when the allowance is exhausted. */
@Composable
private fun TimeRequestSection(
    presets: List<Int>,
    selectedMinutes: Int,
    onSelectMinutes: (Int) -> Unit,
    status: String?,
    busy: Boolean,
    error: String?,
    onAsk: () -> Unit,
    onRefresh: (() -> Unit)?
) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
        Text(
            text = stringResource(R.string.time_request_title),
            color = Color.White,
            style = MaterialTheme.typography.titleLarge,
            textAlign = TextAlign.Center
        )
        if (status == null) {
            Text(
                text = stringResource(R.string.time_request_text),
                color = Color.White.copy(alpha = 0.85f),
                style = MaterialTheme.typography.bodyMedium,
                textAlign = TextAlign.Center
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                presets.forEach { preset ->
                    FilterChip(selected = preset == selectedMinutes, onClick = { onSelectMinutes(preset) }, label = { Text(stringResource(R.string.duration_minutes, preset)) })
                }
            }
            Button(onClick = onAsk, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                Text(if (busy) stringResource(R.string.time_request_sending) else stringResource(R.string.time_request_ask, selectedMinutes))
            }
        } else {
            Text(
                text = when (status) {
                    "approved" -> stringResource(R.string.time_request_approved)
                    "denied" -> stringResource(R.string.time_request_denied)
                    "expired" -> stringResource(R.string.time_request_expired)
                    else -> stringResource(R.string.time_request_pending)
                },
                color = Color.White,
                style = MaterialTheme.typography.bodyLarge,
                textAlign = TextAlign.Center
            )
            if (status == "pending" && onRefresh != null) {
                TextButton(onClick = onRefresh, enabled = !busy) {
                    Text(stringResource(R.string.time_request_refresh), color = Color.White)
                }
            }
            if (status == "denied" || status == "expired") {
                TextButton(onClick = onAsk, enabled = !busy) {
                    Text(stringResource(R.string.time_request_again), color = Color.White)
                }
            }
        }
        if (error != null) {
            Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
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
