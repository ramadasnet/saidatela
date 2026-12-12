package com.saidatela.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import com.saidatela.app.R
import com.saidatela.app.data.model.BonusStatus
import com.saidatela.app.domain.BlockReason
import com.saidatela.app.sync.ProtectionManager
import com.saidatela.app.ui.components.AlertMessage
import com.saidatela.app.ui.components.GuardianCodeFields
import com.saidatela.app.ui.theme.BrandNavy

/**
 * Full screen "Blocked" view. The "Guardian area" button reveals the guardian code form: a valid code pauses
 * protection for 10 minutes, 1 hour or 24 hours. `onOpenApp` is shown for the "protection incomplete" reason.
 * When the allowance is exhausted (`TIME_UP`), `onRequestTime` offers "Ask parents for more time": the parents
 * receive an email with one-click approve / deny links and the request can only be decided once. When the child has time
 * bonuses (`bonuses`), `onUseBonus` uses one right away; once every bonus of the period is used, asking is not possible.
 */
@Composable
fun BlockedScreen(
    reason: BlockReason,
    digits: Int,
    onUnlock: suspend (code: String, reactivateAfterMinutes: Int) -> Result<Unit>,
    onOpenApp: () -> Unit,
    presets: List<Int> = emptyList(),
    onRequestTime: (suspend (minutes: Int) -> Result<String>)? = null,
    onRefreshRequest: (suspend () -> Result<String?>)? = null,
    bonuses: BonusStatus? = null,
    onUseBonus: (suspend () -> Result<Unit>)? = null
) {
    val scope = rememberCoroutineScope()
    var revealed by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    var minutes by remember { mutableIntStateOf(ProtectionManager.DEFAULT_PAUSE_MINUTES) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // Extra-time request state (only used when the allowance is exhausted).
    var requestMinutes by remember { mutableStateOf(presets.firstOrNull() ?: 0) }
    var requestStatus by remember { mutableStateOf<String?>(null) }
    var requestBusy by remember { mutableStateOf(false) }
    var requestError by remember { mutableStateOf<String?>(null) }
    var bonusBusy by remember { mutableStateOf(false) }
    var bonusError by remember { mutableStateOf<String?>(null) }
    val unlockFailed = stringResource(R.string.unlock_failed)
    val sendFailed = stringResource(R.string.time_request_send_failed)
    val refreshFailed = stringResource(R.string.time_request_refresh_failed)

    /** Submits the guardian code form. */
    fun submit() {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            val result = onUnlock(code, minutes)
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
                modifier = Modifier.fillMaxWidth()
            )
            Text(
                text = stringResource(blockReasonText(reason)),
                color = Color.White.copy(alpha = 0.85f),
                style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center
            )

            if (reason == BlockReason.PROTECTION_INCOMPLETE) {
                Button(onClick = onOpenApp) { Text(stringResource(R.string.blocked_open_app)) }
            }

            if (reason == BlockReason.TIME_UP && bonuses != null && onUseBonus != null) {
                BonusSection(
                    bonuses = bonuses,
                    busy = bonusBusy,
                    error = bonusError,
                    onUse = {
                        bonusBusy = true
                        bonusError = null
                        scope.launch {
                            // On success the applied state lifts the block and closes this screen.
                            val result = onUseBonus()
                            bonusBusy = false
                            bonusError = result.exceptionOrNull()?.message
                        }
                    }
                )
            }

            // With requests turned off by the guardians, the time bonuses above are the only way to get more time.
            val requestsOff = bonuses?.timeRequests == false
            if (reason == BlockReason.TIME_UP && !requestsOff && bonuses != null && bonuses.remaining == 0) {
                Text(
                    text = stringResource(if (bonuses.isWeekly) R.string.bonus_no_requests_week else R.string.bonus_no_requests_month),
                    color = Color.White.copy(alpha = 0.85f),
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center
                )
            } else if (reason == BlockReason.TIME_UP && !requestsOff && onRequestTime != null && presets.isNotEmpty()) {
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
                CompositionLocalProvider(LocalContentColor provides Color.White) {
                    GuardianCodeFields(
                        code = code,
                        onCodeChange = { code = it; error = null },
                        minutes = minutes,
                        onMinutesChange = { minutes = it },
                        digits = digits,
                        enabled = !busy
                    )
                }
                Button(onClick = { submit() }, enabled = !busy && code.length == digits, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(if (busy) R.string.action_checking else R.string.blocked_pause))
                }
                AlertMessage(error)
                TextButton(onClick = { revealed = false; code = ""; error = null }) {
                    Text(stringResource(R.string.blocked_hide), color = Color.White)
                }
            } else {
                FilledTonalButton(
                    onClick = { revealed = true; minutes = ProtectionManager.DEFAULT_PAUSE_MINUTES },
                    colors = ButtonDefaults.filledTonalButtonColors(containerColor = Color.White.copy(alpha = 0.15f), contentColor = Color.White)
                ) {
                    Icon(Icons.Filled.Lock, contentDescription = null)
                    Text(stringResource(R.string.parent_area_title), modifier = Modifier.padding(start = 8.dp))
                }
            }
        }
    }
}

/** "Time bonuses" section: counters of the period and the button to use one (only when the allowance is exhausted). */
@Composable
private fun BonusSection(bonuses: BonusStatus, busy: Boolean, error: String?, onUse: () -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
        Text(
            text = stringResource(R.string.bonus_title),
            color = Color.White,
            style = MaterialTheme.typography.titleLarge,
            textAlign = TextAlign.Center
        )
        Text(
            text = bonusStatusText(bonuses),
            color = Color.White.copy(alpha = 0.85f),
            style = MaterialTheme.typography.bodyMedium,
            textAlign = TextAlign.Center
        )
        Button(onClick = onUse, enabled = !busy && bonuses.availableToday > 0, modifier = Modifier.fillMaxWidth()) {
            Text(if (busy) stringResource(R.string.bonus_using) else stringResource(R.string.bonus_use, bonuses.minutes))
        }
        val disabledReason = when {
            bonuses.remaining == 0 -> stringResource(if (bonuses.isWeekly) R.string.bonus_used_up_week else R.string.bonus_used_up_month)
            bonuses.availableToday == 0 -> stringResource(R.string.bonus_daily_limit)
            else -> null
        }
        disabledReason?.let { Text(it, color = Color.White.copy(alpha = 0.85f), style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center) }
        AlertMessage(error)
    }
}

/** "3 of 5 left this month · 1 more today": the period counters, plus today's when bonuses remain. */
@Composable
private fun bonusStatusText(bonuses: BonusStatus): String {
    val left = bonusLeftText(bonuses)
    if (bonuses.remaining == 0) return left
    return left + " · " + pluralStringResource(R.plurals.bonus_more_today, bonuses.availableToday, bonuses.availableToday)
}

/** "3 of 5 left this month" (or "this week"). */
@Composable
fun bonusLeftText(bonuses: BonusStatus): String =
    pluralStringResource(if (bonuses.isWeekly) R.plurals.bonus_left_week else R.plurals.bonus_left_month, bonuses.remaining, bonuses.remaining, bonuses.count)

/** "Ask parents for more time" section, only shown when the allowance is exhausted. */
@OptIn(ExperimentalLayoutApi::class)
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
            // Wraps onto a second line when the presets do not fit the screen width.
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), modifier = Modifier.fillMaxWidth()) {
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
        AlertMessage(error)
    }
}

/** String resource for a block reason. */
fun blockReasonText(reason: BlockReason): Int = when (reason) {
    BlockReason.MANUAL_BLOCK -> R.string.blocked_reason_manual
    BlockReason.OUTSIDE_WINDOW -> R.string.blocked_reason_outside_window
    BlockReason.SCHEDULE -> R.string.blocked_reason_schedule
    BlockReason.APP_BLOCKED -> R.string.blocked_reason_app_blocked
    BlockReason.SETTINGS_BLOCKED -> R.string.blocked_reason_settings
    BlockReason.STORE_BLOCKED -> R.string.blocked_reason_store
    BlockReason.TIME_UP -> R.string.blocked_reason_time_up
    BlockReason.PROTECTED_SCREEN -> R.string.blocked_reason_protected
    BlockReason.PROTECTION_INCOMPLETE -> R.string.blocked_reason_incomplete
}
