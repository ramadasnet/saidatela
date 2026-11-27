package net.ramadasnet.saidatela.ui.screens

import android.content.Context
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.launch
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.service.MonitorService
import net.ramadasnet.saidatela.system.PermissionId
import net.ramadasnet.saidatela.system.PermissionKind
import net.ramadasnet.saidatela.system.PermissionStatus
import net.ramadasnet.saidatela.ui.components.AlertMessage
import net.ramadasnet.saidatela.ui.components.PageScaffold
import net.ramadasnet.saidatela.ui.theme.BrandAmber
import net.ramadasnet.saidatela.ui.theme.BrandGreen

/** Affiliate link used wherever the UI mentions NextDNS. */
private const val NEXT_DNS_URL = "https://nextdns.io/?from=rwtvvhda"

/** `text` with every "NextDNS" substring turned into a tappable link to nextdns.io. */
private fun nextDnsLinks(text: String, linkStyle: SpanStyle): AnnotatedString = buildAnnotatedString {
    var index = 0
    while (true) {
        val at = text.indexOf("NextDNS", index)
        if (at < 0) {
            append(text, index, text.length)
            return@buildAnnotatedString
        }
        append(text, index, at)
        withLink(LinkAnnotation.Url(NEXT_DNS_URL, TextLinkStyles(style = linkStyle))) { append("NextDNS") }
        index = at + "NextDNS".length
    }
}

/**
 * Walks the parent through every permission with an explanation and a button opening the right Settings screen.
 * Re-checks on resume. `onDone` is enabled once the required permissions are granted; `onBack` is optional.
 */
@Composable
fun PermissionsScreen(onDone: () -> Unit, onBack: (() -> Unit)? = null) {
    val context = LocalContext.current
    val checker = AppGraph.permissions
    val nextDns = AppGraph.stateStore.current?.config?.nextDns
    val nextDnsEnabled = nextDns != null && nextDns.enabled && !nextDns.code.isNullOrBlank()
    var items by remember { mutableStateOf(checker.all(nextDnsEnabled)) }
    var reportedMissing by remember { mutableStateOf<List<String>?>(null) }
    var optionalMissing by remember { mutableStateOf<List<PermissionStatus>>(emptyList()) }
    var showOptionalDialog by remember { mutableStateOf(false) }

    /** Reloads the statuses. */
    fun refresh() {
        items = checker.all(nextDnsEnabled)
        AppGraph.enforcement.refreshPermissions()
        MonitorService.refreshNotification(context)
        val missing = items.filter { !it.granted }.map { it.id.wireId }
        if (missing != reportedMissing) {
            reportedMissing = missing
            AppGraph.scope.launch { AppGraph.sync.heartbeat("permissions", force = true) }
        }
    }

    // Back from Settings (or a permission dialog): end the grace so Settings is guarded and blocked again. The next
    // Grant tap opens a new one.
    LifecycleResumeEffect(Unit) {
        AppGraph.settingsGuard.revokeGrace()
        refresh()
        onPauseOrDispose { }
    }

    val runtimeLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { refresh() }
    val activityLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { refresh() }

    /**
     * Opens the right flow for a permission. The grace granted first lets Settings, the permission dialogs and the VPN
     * consent through the enforcement and the settings guard until the user comes back.
     */
    fun request(item: PermissionStatus) {
        AppGraph.settingsGuard.grantGrace()
        // Android silently ignores a background location request while foreground location is not granted.
        val runtimePermissions = if (item.id == PermissionId.BACKGROUND_LOCATION && !checker.hasFineLocation()) {
            items.first { it.id == PermissionId.LOCATION }.runtimePermissions
        } else {
            item.runtimePermissions
        }
        when (item.kind) {
            PermissionKind.RUNTIME -> if (runtimePermissions.isNotEmpty()) runtimeLauncher.launch(runtimePermissions.toTypedArray()) else openSettings(context, checker.settingsIntent(item.id))
            PermissionKind.VPN_CONSENT -> {
                val consent = checker.vpnConsentIntent()
                if (consent != null) activityLauncher.launch(consent) else refresh()
            }
            PermissionKind.SETTINGS -> openSettings(context, checker.settingsIntent(item.id))
        }
    }

    fun finish() {
        showOptionalDialog = false
        AppGraph.scope.launch { AppGraph.sync.heartbeat("permissions-done", force = true) }
        onDone()
    }

    fun continueSetup(confirmed: Boolean = false) {
        val current = checker.all(nextDnsEnabled)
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
            PermissionCard(item = item, onRequest = { request(item) })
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

    if (showOptionalDialog) {
        AlertDialog(
            onDismissRequest = { showOptionalDialog = false },
            title = { Text(stringResource(R.string.permissions_missing_optional_title)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
                    val linkStyle = SpanStyle(color = MaterialTheme.colorScheme.primary, textDecoration = TextDecoration.Underline)
                    optionalMissing.forEach { item ->
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(text = stringResource(item.title), style = MaterialTheme.typography.titleSmall)
                            Text(text = nextDnsLinks(stringResource(item.id.consequence), linkStyle), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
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

/** One permission row with status icon, explanation and action button. */
@Composable
private fun PermissionCard(item: PermissionStatus, onRequest: () -> Unit) {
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
                val linkStyle = SpanStyle(color = MaterialTheme.colorScheme.primary, textDecoration = TextDecoration.Underline)
                Text(text = if (item.required) stringResource(R.string.permissions_required, title) else title, style = MaterialTheme.typography.titleMedium)
                Text(text = nextDnsLinks(stringResource(item.description), linkStyle), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (!item.granted) {
                OutlinedButton(onClick = onRequest) { Text(stringResource(R.string.permissions_grant)) }
            }
        }
    }
}

/** Starts a settings intent, ignoring devices that lack the screen. */
private fun openSettings(context: Context, intent: Intent) {
    try {
        context.startActivity(intent)
    } catch (error: Exception) {
        // Some OEM builds do not expose the screen: nothing else we can do here.
    }
}
