package com.saidatela.app.sync

import android.content.Context
import android.os.SystemClock
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive
import com.saidatela.app.AppGraph
import com.saidatela.app.BuildConfig
import com.saidatela.app.R
import com.saidatela.app.data.api.ApiException
import com.saidatela.app.data.api.DeviceApi
import com.saidatela.app.data.model.AppsRequest
import com.saidatela.app.data.model.CommandAckRequest
import com.saidatela.app.data.model.DeviceCommand
import com.saidatela.app.data.model.DeviceState
import com.saidatela.app.data.model.HeartbeatRequest
import com.saidatela.app.data.model.NetworkInfo
import com.saidatela.app.data.model.PendingCommandAck
import com.saidatela.app.data.model.ProtectionReport
import com.saidatela.app.data.model.PushTokenRequest
import com.saidatela.app.data.model.VpnInfo
import com.saidatela.app.data.store.QueueStore
import com.saidatela.app.data.store.SecureStore
import com.saidatela.app.data.store.StateStore
import com.saidatela.app.service.DnsVpnService
import com.saidatela.app.service.EnforcementController
import com.saidatela.app.service.ForegroundTracker
import com.saidatela.app.service.UsageSession
import com.saidatela.app.system.AppInventory
import com.saidatela.app.system.ChildNotifications
import com.saidatela.app.system.DeviceInfoProvider
import com.saidatela.app.system.LocationReporter
import com.saidatela.app.system.NetworkSnapshot
import com.saidatela.app.system.NextDns
import com.saidatela.app.system.PermissionChecker

/**
 * Orchestrates the conversation with the server: heartbeats, state refresh, command handling, installed apps,
 * push token registration and the offline queues. Every entry point handles 401 by unlinking the device.
 */
class SyncManager(
    private val context: Context,
    scope: CoroutineScope,
    private val api: DeviceApi,
    private val secureStore: SecureStore,
    private val stateStore: StateStore,
    private val queueStore: QueueStore,
    private val usage: UsageSession,
    private val protection: ProtectionManager,
    private val events: EventReporter,
    private val notifications: ChildNotifications,
    private val inventory: AppInventory,
    private val location: LocationReporter,
    private val enforcement: EnforcementController,
    private val deviceInfo: DeviceInfoProvider,
    private val foreground: ForegroundTracker,
    private val unlinker: Unlinker,
    private val permissions: PermissionChecker,
    private val networkSnapshot: suspend () -> NetworkSnapshot
) {
    private val heartbeatMutex = Mutex()
    private val heartbeatFlight = HeartbeatFlight(scope)
    @Volatile
    private var heartbeatRetryAt = 0L
    private var heartbeatToken: String? = null

    private val appsMutex = Mutex()
    private val appsCache = AppInventoryCache()
    private var uploadedAppsGeneration = -1

    @Volatile
    private var lastHeartbeatAt: Long = 0L
    private var lastHeartbeatStartedAt = 0L
    @Volatile
    private var lastActiveHeartbeat: Pair<String, Long>? = null

    /** Milliseconds until the server's Retry-After allows another heartbeat, or 0 when not rate limited. */
    fun heartbeatRetryDelayMillis(): Long = (heartbeatRetryAt - SystemClock.elapsedRealtime()).coerceAtLeast(0L)

    /** Time of the last successful heartbeat (epoch millis). */
    val lastSuccessfulHeartbeat: Long
        get() = lastHeartbeatAt

    /** Sends a heartbeat and applies the returned state. Returns true on success. Single flight. */
    suspend fun heartbeat(reason: String, force: Boolean = false, pushReceivedAt: Long = 0L): Boolean {
        val token = secureStore.deviceToken?.takeIf { it.isNotBlank() } ?: return false
        val activeHeartbeat = lastActiveHeartbeat
        if (reason == "periodic" && activeHeartbeat != null && activeHeartbeat.first == token &&
            SystemClock.elapsedRealtime() - activeHeartbeat.second < AppGraph.batteryCadence.intervalMillis(BuildConfig.HEARTBEAT_ACTIVE_SECONDS * 1_000L)
        ) return true
        val notBefore = pushReceivedAt.coerceAtMost(SystemClock.elapsedRealtimeNanos())
        val ok = if (force) {
            sendHeartbeat(token, reason, force = true)
        } else {
            heartbeatFlight.run(notBefore) { sendHeartbeat(token, reason, notBefore = notBefore) }
        }
        if (!ok || secureStore.deviceToken != token) return false
        if (reason == "tick") lastActiveHeartbeat = token to SystemClock.elapsedRealtime()
        return true
    }

    private suspend fun sendHeartbeat(token: String, reason: String, force: Boolean = false, notBefore: Long = 0L): Boolean {
        return heartbeatMutex.withLock {
            if (secureStore.deviceToken != token) return@withLock false
            if (heartbeatToken != token) {
                heartbeatToken = token
                heartbeatRetryAt = 0L
                lastHeartbeatAt = 0L
                lastHeartbeatStartedAt = 0L
            }
            if (SystemClock.elapsedRealtime() < heartbeatRetryAt) return@withLock false
            val recentlySynced = if (notBefore > 0L) {
                lastHeartbeatStartedAt >= notBefore
            } else {
                System.currentTimeMillis() - lastHeartbeatAt < HEARTBEAT_DEBOUNCE_MILLIS
            }
            if (!force && recentlySynced) return@withLock true
            try {
                usage.persist()
                val cached = stateStore.read()
                val privacyMode = cached?.config?.privacyMode == true
                // Read even in privacy mode: the provider refreshes the monitor, settling pending Wi-Fi transitions.
                val network = networkSnapshot().takeUnless { privacyMode }
                val nextDns = cached?.config?.nextDns
                val dnsCode = NextDns.enabledCode(nextDns)
                val dnsHostname = dnsCode?.let { NextDns.privateDnsNetwork(context)?.hostname }
                val date = usage.effectiveDate
                val appUsageChildId = cached?.device?.childId?.takeIf { it.isNotBlank() && !privacyMode }
                val appUsage = appUsageChildId?.let { usage.appUsage(date, it).takeIf { entries -> entries.isNotEmpty() } }
                val request = HeartbeatRequest(
                    date = date,
                    usedSecondsToday = usage.usedSeconds(),
                    foregroundApp = if (privacyMode) null else foreground.current.value,
                    batteryLevel = deviceInfo.batteryLevel(),
                    network = network?.type?.let { NetworkInfo(type = it, ssid = network.ssid, wifiAwaySince = network.wifiAwaySince) },
                    vpn = network?.let { VpnInfo(active = it.vpnActive, name = it.vpnName) },
                    protection = cached?.protection?.let { ProtectionReport(active = it.active, reactivateAt = it.reactivateAt) },
                    appVersion = deviceInfo.appVersion,
                    osVersion = deviceInfo.osVersion,
                    missingPermissions = permissions.missingPermissions(nextDns),
                    dnsMode = NextDns.mode(dnsCode, dnsHostname, DnsVpnService.isRunning),
                    appUsage = appUsage,
                    appUsageChildId = appUsageChildId.takeIf { appUsage != null }
                )
                val startedAt = SystemClock.elapsedRealtimeNanos()
                val state = api.heartbeat(request)
                if (secureStore.deviceToken != token) return@withLock false
                applyState(state)
                lastHeartbeatStartedAt = startedAt
                lastHeartbeatAt = System.currentTimeMillis()
                Log.d(TAG, "Heartbeat ok ($reason)")

                // applyState already attempted the command acknowledgements.
                drainQueues(includeAcks = false)
                true
            } catch (error: ApiException) {
                if (secureStore.deviceToken != token) return@withLock false
                if (error.statusCode == 429) {
                    heartbeatRetryAt = SystemClock.elapsedRealtime() + (error.retryAfterSeconds ?: ACK_RETRY_SECONDS) * 1000L
                }
                handleApiError(error, "heartbeat")
                false
            } catch (error: Exception) {
                Log.d(TAG, "Heartbeat failed ($reason): ${error.message}")
                false
            }
        }
    }

    suspend fun drainQueues(includeAcks: Boolean = true) {
        protection.flushPending()
        if (includeAcks) flushAcks()
        events.flush()
    }

    /** GET /api/device/state and apply it. */
    suspend fun fetchState(): Boolean {
        if (!secureStore.isPaired) return false
        return try {
            applyState(api.getState())
            true
        } catch (error: ApiException) {
            handleApiError(error, "state")
            false
        } catch (error: Exception) {
            Log.d(TAG, "State fetch failed: ${error.message}")
            false
        }
    }

    /**
     * POST /api/device/bonus: uses one time bonus and applies the returned state like a heartbeat, so a time-up block
     * lifts right away. Needs connectivity and is never queued. Failures carry the server's localized message.
     */
    suspend fun useBonus(): Result<Unit> {
        if (!secureStore.isPaired) return Result.failure(IllegalStateException(context.getString(R.string.error_network)))
        // Shares the heartbeat lock so an older heartbeat state cannot overwrite the bonus state.
        return heartbeatMutex.withLock {
            try {
                applyState(api.useBonus(), reportedUsage = false)
                Result.success(Unit)
            } catch (error: ApiException) {
                handleApiError(error, "bonus")
                Result.failure(IllegalStateException(error.statusMessage))
            } catch (error: Exception) {
                Log.d(TAG, "Bonus failed: ${error.message}")
                Result.failure(IllegalStateException(context.getString(R.string.error_network)))
            }
        }
    }

    /**
     * Stores a server state: keeps the local protection while a report is pending (merged atomically in the store),
     * syncs the reactivation alarm, anchors the usage counters, starts / stops the DNS tunnel and processes the
     * commands. A state answering a request that did not send the local usage (a bonus) is applied with
     * `reportedUsage = false` and keeps the last reported usage anchor.
     */
    suspend fun applyState(server: DeviceState, reportedUsage: Boolean = true) {
        val merged = usage.saveServerState(server.copy(commands = emptyList()))
        protection.syncAlarm(merged.protection)

        if (reportedUsage && merged.allowance.date == usage.date) {
            usage.markSynced(merged.allowance.usedSeconds)
        }

        syncDns(merged)
        location.applyAutoTrackingState(merged.config.autoLocation)
        enforcement.refreshActiveBlock()
        handleCommands(server.commands)
    }

    /** Starts or stops the DNS tunnel according to the NextDNS configuration (independent of the protection pause). */
    fun syncDns(state: DeviceState) {
        val code = NextDns.enabledCode(state.config.nextDns)
        if (code == null) {
            DnsVpnService.stop(context)
            return
        }
        when (NextDns.tunnelAction(code, NextDns.privateDnsNetwork(context))) {
            NextDns.TunnelAction.KEEP -> Unit
            NextDns.TunnelAction.START -> DnsVpnService.start(context, code)
            NextDns.TunnelAction.STOP -> DnsVpnService.stop(context)
        }
    }

    /**
     * Handles each pending command and queues its acknowledgement. Effects run before a success is marked
     * handled, and a failure is not marked at all: the server resends it and the effect runs again instead
     * of being reported as ok. An already handled command whose acknowledgement is still queued keeps that
     * result; only a lost successful acknowledgement is re-queued as ok.
     */
    private suspend fun handleCommands(commands: List<DeviceCommand>) {
        for (command in commands) {
            val alreadyHandled = queueStore.isCommandHandled(command.id)
            val queued = if (alreadyHandled) queueStore.pendingAcks().find { it.commandId == command.id } else null
            val effect = if (alreadyHandled) {
                null
            } else {
                try {
                    handleCommand(command)
                } catch (error: Exception) {
                    CommandAckRequest(result = "failed", error = error.message ?: error.javaClass.simpleName)
                }
            }
            val decision = CommandAckPolicy.decide(alreadyHandled, queued, effect)
            // Only a successful effect is remembered. A failed one is retried when the server resends it,
            // instead of being acknowledged as ok.
            if (decision.markHandled) queueStore.markCommandHandled(command.id)
            if (decision.replaceQueuedAck) {
                queueStore.enqueueAck(PendingCommandAck(commandId = command.id, result = decision.ack.result, error = decision.ack.error))
            }
        }
        flushAcks()
    }

    /** Delivers the persisted command acknowledgements (retried across restarts). Honors 429 + Retry-After. */
    suspend fun flushAcks() {
        val pendingAcks = queueStore.pendingAcks()
        if (pendingAcks.isEmpty()) {
            queueStore.setAckRetryAt(0L)
            return
        }
        // The deadline is stored with the queue so recreating SyncManager cannot retry before Retry-After.
        if (System.currentTimeMillis() < queueStore.ackRetryAt()) return
        for (pending in pendingAcks) {
            try {
                api.ackCommand(pending.commandId, CommandAckRequest(pending.result, pending.error))
                queueStore.removeAck(pending.commandId)
            } catch (error: ApiException) {
                when {
                    error.isUnauthorized -> {
                        handleApiError(error, "ack")
                        return
                    }
                    error.statusCode == 429 -> {
                        // Rate limited: honor Retry-After and stop the batch.
                        queueStore.setAckRetryAt(System.currentTimeMillis() + (error.retryAfterSeconds ?: ACK_RETRY_SECONDS) * 1000L)
                        return
                    }
                    error.statusCode in 400..499 -> {
                        // Rejected for good: the server will re-send the command if the ack still matters.
                        Log.w(TAG, "Ack rejected for ${pending.commandId}: ${error.statusMessage}")
                        queueStore.removeAck(pending.commandId)
                    }
                    else -> return // Keep the queue for a later heartbeat.
                }
            } catch (error: Exception) {
                Log.d(TAG, "Ack failed for ${pending.commandId}: ${error.message}")
                return // Keep the queue for a later heartbeat.
            }
        }
        queueStore.setAckRetryAt(0L)
    }

    /** Executes one command and returns its acknowledgement. */
    private suspend fun handleCommand(command: DeviceCommand): CommandAckRequest = when (command.type) {
        DeviceCommand.LOCATE -> {
            val result = location.report()
            if (result.isSuccess) CommandAckRequest("ok") else CommandAckRequest("failed", result.exceptionOrNull()?.message ?: "Location unavailable")
        }
        DeviceCommand.EXTRA_TIME -> {
            val minutes = command.payload["minutes"]?.jsonPrimitive?.intOrNull ?: 0
            if (minutes > 0) notifications.showExtraTime(minutes)
            enforcement.refreshActiveBlock()
            CommandAckRequest("ok")
        }
        DeviceCommand.REACTIVATE -> {
            protection.reactivate("manual")
            CommandAckRequest("ok")
        }
        DeviceCommand.SYNC -> CommandAckRequest("ok")
        else -> CommandAckRequest("failed", "Unknown command type ${command.type}")
    }

    /** PUT /api/device/apps when the inventory changed, when forced or when the daily interval elapsed. */
    suspend fun syncApps(force: Boolean, packageChange: Boolean = false): Boolean = appsMutex.withLock {
        if (!secureStore.isPaired) return@withLock false
        try {
            val maxAge = BuildConfig.APPS_SYNC_HOURS * 3_600_000L
            val cached = appsCache.get(force, SystemClock.elapsedRealtime(), maxAge) {
                withContext(Dispatchers.IO) {
                    val apps = inventory.collect()
                    AppsRequest(apps) to inventory.signature(apps)
                }
            }
            val elapsed = System.currentTimeMillis() - queueStore.appsSyncedAt()
            val packageChangeAlreadyUploaded = !packageChange || uploadedAppsGeneration == cached.generation
            if (!force && packageChangeAlreadyUploaded && elapsed < maxAge && cached.signature == queueStore.appsSignature()) return@withLock true
            api.putApps(cached.request)
            queueStore.setAppsSignature(cached.signature)
            uploadedAppsGeneration = cached.generation
            true
        } catch (error: ApiException) {
            handleApiError(error, "apps")
            false
        } catch (error: Exception) {
            Log.d(TAG, "Apps sync failed: ${error.message}")
            false
        }
    }

    fun invalidateAppInventory() {
        appsCache.invalidate()
    }

    fun setAppInventoryObserverActive(active: Boolean) {
        appsCache.setObserved(active)
    }

    /** Registers the FCM token when it differs from the last accepted one. */
    suspend fun registerPushToken(token: String, force: Boolean = false) {
        if (!secureStore.isPaired || token.isBlank()) return
        if (!force && queueStore.pushedToken() == token) return
        try {
            api.sendPushToken(PushTokenRequest(token = token))
            queueStore.setPushedToken(token)
        } catch (error: ApiException) {
            handleApiError(error, "push-token")
        } catch (error: Exception) {
            Log.d(TAG, "Push token registration failed: ${error.message}")
        }
    }

    /** Reconciles automatic tracking when the app opens; location is no longer collected just because it opened. */
    suspend fun reportLocationIfDue() {
        if (!secureStore.isPaired) return
        location.syncAutoTracking(stateStore.read()?.config?.autoLocation == true)
    }

    /** Unlinks on 401, logs everything else. */
    private suspend fun handleApiError(error: ApiException, what: String) {
        if (error.isUnauthorized) {
            unlinker.unlink("401 on $what")
        } else {
            Log.w(TAG, "$what failed: ${error.statusCode} ${error.statusMessage}")
        }
    }

    companion object {
        private const val TAG = "SyncManager"
        private const val HEARTBEAT_DEBOUNCE_MILLIS = 3_000L
        private const val ACK_RETRY_SECONDS = 60
    }
}
