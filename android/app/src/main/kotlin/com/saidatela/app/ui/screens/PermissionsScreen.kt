package com.saidatela.app.ui.screens

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.launch
import com.saidatela.app.AppGraph
import com.saidatela.app.R
import com.saidatela.app.service.MonitorService
import com.saidatela.app.system.AccessibilityConsent
import com.saidatela.app.system.PermissionId
import com.saidatela.app.system.PermissionKind
import com.saidatela.app.system.PermissionStatus
import com.saidatela.app.system.canReviewAccessibilityDisclosure
import com.saidatela.app.ui.components.AlertMessage
import com.saidatela.app.ui.components.PageScaffold
import com.saidatela.app.ui.theme.BrandAmber
import com.saidatela.app.ui.theme.BrandGreen

/**
 * Walks the parent through every permission with an explanation and a button opening the right Settings screen.
 * Re-checks on resume. `onDone` is enabled once the required permissions are granted; `onBack` is optional.
 * `guardian` is true only inside the authenticated Guardian area: only there can accessibility consent be revoked, or
 * given again after a guardian revoked it.
 */
@Composable
fun PermissionsScreen(onDone: () -> Unit, onBack: (() -> Unit)? = null, guardian: Boolean = false) {
    val context = LocalContext.current
    val checker = AppGraph.permissions
    var items by remember { mutableStateOf(checker.all()) }
    var accessibilityEnabled by remember { mutableStateOf(checker.isAccessibilityEnabled()) }
    var accessibilityConsent by remember { mutableStateOf(checker.accessibilityConsentState) }
    var reportedMissing by remember { mutableStateOf<List<String>?>(null) }
    var optionalMissing by remember { mutableStateOf<List<PermissionStatus>>(emptyList()) }
    var showOptionalDialog by remember { mutableStateOf(false) }
    var showAccessibilityDisclosure by rememberSaveable { mutableStateOf(false) }
    var guardianPauseExpired by rememberSaveable { mutableStateOf(false) }

    fun canChangeAccessibilityConsent(): Boolean {
        if (!guardian || AppGraph.protection.hasActiveGuardianPause()) return true
        guardianPauseExpired = true
        return false
    }

    /** Reloads the statuses. */
    fun refresh() {
        items = checker.all()
        accessibilityEnabled = checker.isAccessibilityEnabled()
        accessibilityConsent = checker.accessibilityConsentState
        AppGraph.enforcement.refreshPermissions()
        MonitorService.refreshNotification(context)
        val missing = items.filter { !it.granted }.map { it.id.wireId }
        if (missing != reportedMissing) {
            reportedMissing = missing
            AppGraph.scope.launch { AppGraph.sync.heartbeat("permissions", force = true) }
        }
    }

    LifecycleResumeEffect(Unit) {
        AppGraph.settingsGuard.finishPermissionRequest()
        refresh()
        onPauseOrDispose { }
    }

    DisposableEffect(Unit) {
        onDispose {
            if (context.findActivity()?.isChangingConfigurations != true) {
                AppGraph.settingsGuard.finishPermissionRequest()
            }
        }
    }

    fun onPermissionResult() {
        AppGraph.settingsGuard.finishPermissionRequest()
        refresh()
    }

    val runtimeLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { onPermissionResult() }
    // Large-screen two-pane and OEM singleTask Settings activities trampoline with FLAG_ACTIVITY_NEW_TASK and
    // immediately deliver RESULT_CANCELED while the user is still in Settings. Only clear immediately on a real
    // result; otherwise LifecycleResumeEffect and foreground tracking terminate the request when leaving Settings.
    val activityLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode != Activity.RESULT_CANCELED) {
            AppGraph.settingsGuard.finishPermissionRequest()
        }
        refresh()
    }

    fun launchPermission(id: PermissionId, intent: Intent?) {
        if (intent == null) return
        AppGraph.settingsGuard.startPermissionRequest(id)
        try {
            activityLauncher.launch(intent)
        } catch (error: ActivityNotFoundException) {
            onPermissionResult()
        } catch (error: SecurityException) {
            onPermissionResult()
        }
    }

    /** Opens the system flow for this permission until the user returns to Saidatela or leaves that flow. */
    fun request(item: PermissionStatus) {
        if (item.id == PermissionId.ACCESSIBILITY) {
            showAccessibilityDisclosure = canChangeAccessibilityConsent() &&
                canReviewAccessibilityDisclosure(checker.accessibilityConsentState, guardian)
            return
        }

        // Android silently ignores a background location request while foreground location is not granted.
        val runtimePermissions = if (item.id == PermissionId.BACKGROUND_LOCATION && !checker.hasFineLocation()) {
            items.first { it.id == PermissionId.LOCATION }.runtimePermissions
        } else {
            item.runtimePermissions
        }
        when (item.kind) {
            PermissionKind.RUNTIME -> {
                if (item.id == PermissionId.BACKGROUND_LOCATION && checker.hasFineLocation()) {
                    AppGraph.settingsGuard.startPermissionRequest(item.id)
                }
                try {
                    runtimeLauncher.launch(runtimePermissions.toTypedArray())
                } catch (error: ActivityNotFoundException) {
                    onPermissionResult()
                } catch (error: SecurityException) {
                    onPermissionResult()
                }
            }
            PermissionKind.SETTINGS -> launchPermission(item.id, checker.settingsIntent(item.id))
        }
    }

    fun finish() {
        showOptionalDialog = false
        AppGraph.settingsGuard.finishPermissionRequest()
        AppGraph.scope.launch { AppGraph.sync.heartbeat("permissions-done", force = true) }
        onDone()
    }

    fun continueSetup(confirmed: Boolean = false) {
        val current = checker.all()
        items = current
        if (current.any { it.required && !it.granted }) {
            showOptionalDialog = false
            return
        }
        val missing = current.filter { !it.required && !it.granted }
        if (!confirmed && missing.isNotEmpty()) {
            optionalMissing = missing
            showOptionalDialog = true
            return
        }
        finish()
    }

    val requiredMissing = items.any { it.required && !it.granted }

    PageScaffold(title = stringResource(R.string.permissions_title), subtitle = stringResource(R.string.permissions_subtitle)) {
        items.forEach { item ->
            val revokedForChild = item.id == PermissionId.ACCESSIBILITY && !canReviewAccessibilityDisclosure(accessibilityConsent, guardian)
            PermissionCard(item = item, onRequest = if (revokedForChild) null else { { request(item) } })
            if (revokedForChild) {
                AlertMessage(stringResource(R.string.accessibility_disclosure_revoked_child, stringResource(R.string.parent_area_title)), warning = true)
            }
            if (item.id == PermissionId.ACCESSIBILITY && guardian && accessibilityConsent == AccessibilityConsent.ACCEPTED) {
                OutlinedButton(
                    onClick = {
                        if (canChangeAccessibilityConsent()) {
                            checker.revokeAccessibilityConsent()
                            refresh()
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text(stringResource(R.string.accessibility_disclosure_revoke)) }
            }
            if (item.id == PermissionId.ACCESSIBILITY && guardian && accessibilityConsent == AccessibilityConsent.REVOKED && accessibilityEnabled) {
                AlertMessage(stringResource(R.string.accessibility_disclosure_revoked_settings, stringResource(R.string.accessibility_service_label)), warning = true)
            }
            if (item.id == PermissionId.ACCESSIBILITY && guardianPauseExpired) {
                AlertMessage(stringResource(R.string.accessibility_disclosure_guardian_expired), warning = true)
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
            if (requiredMissing) {
                AlertMessage(stringResource(R.string.permissions_missing_required), warning = true)
            }
            Button(onClick = { continueSetup() }, enabled = !requiredMissing, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.action_continue)) }
            if (onBack != null) {
                TextButton(onClick = onBack, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.action_back)) }
            }
        }
    }

    if (showAccessibilityDisclosure) {
        fun respond(agreed: Boolean) {
            if (!showAccessibilityDisclosure) return
            showAccessibilityDisclosure = false
            if (!canChangeAccessibilityConsent()) return
            val accepted = checker.respondToAccessibilityDisclosure(agreed, byGuardian = guardian)
            if (accepted && !checker.isAccessibilityEnabled()) {
                launchPermission(PermissionId.ACCESSIBILITY, checker.settingsIntent(PermissionId.ACCESSIBILITY))
            } else {
                refresh()
            }
        }

        AccessibilityDisclosure(accessibilityEnabled, onResponse = ::respond)
    }

    if (showOptionalDialog) {
        AlertDialog(
            onDismissRequest = { showOptionalDialog = false },
            title = { Text(stringResource(R.string.permissions_missing_optional_title)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
                    optionalMissing.forEach { item ->
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(text = stringResource(item.title), style = MaterialTheme.typography.titleSmall)
                            Text(text = stringResource(item.id.consequence), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { continueSetup(confirmed = true) }) { Text(stringResource(R.string.permissions_continue_anyway)) }
            },
            dismissButton = {
                TextButton(onClick = { showOptionalDialog = false }) { Text(stringResource(R.string.permissions_review)) }
            }
        )
    }
}

@Composable
private fun AccessibilityDisclosure(accessibilityEnabled: Boolean, onResponse: (Boolean) -> Unit) {
    Dialog(
        onDismissRequest = {},
        properties = DialogProperties(
            dismissOnBackPress = false,
            dismissOnClickOutside = false,
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false
        )
    ) {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(modifier = Modifier.safeDrawingPadding().padding(horizontal = 24.dp, vertical = 16.dp)) {
                Column(
                    modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(stringResource(R.string.accessibility_disclosure_title), style = MaterialTheme.typography.headlineSmall)
                    DisclosureSection(
                        title = stringResource(R.string.accessibility_disclosure_purpose_title),
                        body = stringResource(R.string.accessibility_disclosure_purpose_text)
                    )
                    DisclosureSection(
                        title = stringResource(R.string.accessibility_disclosure_data_title),
                        body = stringResource(R.string.accessibility_disclosure_data_text)
                    )
                    DisclosureSection(
                        title = stringResource(R.string.accessibility_disclosure_privacy_title),
                        body = stringResource(R.string.accessibility_disclosure_privacy_text)
                    )
                    val nextStep = if (accessibilityEnabled) R.string.accessibility_disclosure_enabled else R.string.accessibility_disclosure_enable
                    Text(stringResource(nextStep), style = MaterialTheme.typography.bodyMedium)
                    Text(
                        stringResource(
                            R.string.accessibility_disclosure_revocation_note,
                            stringResource(R.string.parent_area_title),
                            stringResource(R.string.parent_permissions_review),
                            stringResource(R.string.accessibility_disclosure_revoke)
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Column(modifier = Modifier.padding(top = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { onResponse(true) }, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.accessibility_disclosure_agree))
                    }
                    OutlinedButton(onClick = { onResponse(false) }, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.accessibility_disclosure_decline))
                    }
                }
            }
        }
    }
}

@Composable
private fun DisclosureSection(title: String, body: String) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, style = MaterialTheme.typography.titleSmall)
        Text(body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** One permission row with status icon, explanation and action button (none without `onRequest`). */
@Composable
private fun PermissionCard(item: PermissionStatus, onRequest: (() -> Unit)?) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Icon(
                imageVector = if (item.granted) Icons.Filled.CheckCircle else Icons.Filled.Warning,
                contentDescription = stringResource(if (item.granted) R.string.permissions_granted else R.string.permissions_missing),
                tint = if (item.granted) BrandGreen else BrandAmber,
                modifier = Modifier.size(28.dp)
            )
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                val title = stringResource(item.title)
                Text(text = if (item.required) stringResource(R.string.permissions_required, title) else title, style = MaterialTheme.typography.titleMedium)
                Text(text = stringResource(item.description), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (!item.granted && onRequest != null) {
                val action = if (item.id == PermissionId.ACCESSIBILITY) R.string.accessibility_disclosure_review else R.string.permissions_grant
                OutlinedButton(onClick = onRequest) { Text(stringResource(action)) }
            }
        }
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
