package net.ramadasnet.saidatela.sync

import android.content.Context
import android.util.Log
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive
import net.ramadasnet.saidatela.BuildConfig
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.data.api.ApiException
import net.ramadasnet.saidatela.data.api.DeviceApi
import net.ramadasnet.saidatela.data.model.AppsRequest
import net.ramadasnet.saidatela.data.model.CommandAckRequest
import net.ramadasnet.saidatela.data.model.DeviceCommand
import net.ramadasnet.saidatela.data.model.DeviceState
import net.ramadasnet.saidatela.data.model.HeartbeatRequest
import net.ramadasnet.saidatela.data.model.NetworkInfo
import net.ramadasnet.saidatela.data.model.PendingCommandAck
import net.ramadasnet.saidatela.data.model.ProtectionReport
import net.ramadasnet.saidatela.data.model.PushTokenRequest
import net.ramadasnet.saidatela.data.model.VpnInfo
import net.ramadasnet.saidatela.data.store.QueueStore
import net.ramadasnet.saidatela.data.store.SecureStore
import net.ramadasnet.saidatela.data.store.StateStore
import net.ramadasnet.saidatela.service.DnsVpnService
import net.ramadasnet.saidatela.service.EnforcementController
import net.ramadasnet.saidatela.service.ForegroundTracker
import net.ramadasnet.saidatela.service.UsageSession
import net.ramadasnet.saidatela.system.AppInventory
import net.ramadasnet.saidatela.system.ChildNotifications
import net.ramadasnet.saidatela.system.DeviceInfoProvider
import net.ramadasnet.saidatela.system.LocationReporter
import net.ramadasnet.saidatela.system.NetworkSnapshot
import net.ramadasnet.saidatela.system.PermissionChecker

/**
 * Orchestrates the conversation with the server: heartbeats, state refresh, command handling, installed apps,
 * push token registration and the offline queues. Every entry point handles 401 by unlinking the device.
 */
class SyncManager(
    private val context: Context,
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
    private val networkSnapshot: () -> NetworkSnapshot
) {
    private val heartbeatMutex = Mutex()

    @Volatile
    private var lastHeartbeatAt: Long = 0L

    /** Time of the last successful heartbeat (epoch millis). */
    val lastSuccessfulHeartbeat: Long
        get() = lastHeartbeatAt

    /** Sends a heartbeat and applies the returned state. Returns true on success. Single flight. */
    suspend fun heartbeat(reason: String, force: Boolean = false): Boolean {
        if (!secureStore.isPaired) return false
        val now = System.currentTimeMillis()
        if (!force && now - lastHeartbeatAt < HEARTBEAT_DEBOUNCE_MILLIS) return true
        return heartbeatMutex.withLock {
            if (!force && System.currentTimeMillis() - lastHeartbeatAt < HEARTBEAT_DEBOUNCE_MILLIS) return@withLock true
            try {
                usage.persist()
                val cached = stateStore.read()
                val privacyMode = cached?.config?.privacyMode == true
                val network = if (privacyMode) null else networkSnapshot()
                val nextDns = cached?.config?.nextDns
                val request = HeartbeatRequest(
                    date = usage.effectiveDate,
                    usedSecondsToday = usage.usedSeconds(),
                    foregroundApp = foreground.current.value,
                    batteryLevel = deviceInfo.batteryLevel(),
                    network = network?.let { NetworkInfo(type = it.type, ssid = it.ssid) },
                    vpn = network?.let { VpnInfo(active = it.vpnActive, name = it.vpnName) },
                    protection = cached?.protection?.let { ProtectionReport(active = it.active, reactivateAt = it.reactivateAt) },
                    appVersion = deviceInfo.appVersion,
                    osVersion = deviceInfo.osVersion,
                    missingPermissions = permissions.missingPermissions(nextDns != null && nextDns.enabled && !nextDns.code.isNullOrBlank())
                )
                val state = api.heartbeat(request)
                applyState(state)
                lastHeartbeatAt = System.currentTimeMillis()
                Log.d(TAG, "Heartbeat ok ($reason)")

                // Drain the queues while we know the network works.
                protection.flushPending()
                flushAcks()
                events.flush()
                true
            } catch (error: ApiException) {
                handleApiError(error, "heartbeat")
                false
            } catch (error: Exception) {
                Log.d(TAG, "Heartbeat failed ($reason): ${error.message}")
                false
            }
        }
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
        val merged = stateStore.saveServerState(server.copy(commands = emptyList()))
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
        val nextDns = state.config.nextDns
        val code = nextDns?.code?.trim().orEmpty()
        if (nextDns != null && nextDns.enabled && code.isNotEmpty()) {
            DnsVpnService.start(context, code)
        } else {
            DnsVpnService.stop(context)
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
    suspend fun syncApps(force: Boolean): Boolean {
        if (!secureStore.isPaired) return false
        return try {
            val apps = inventory.collect()
            val signature = inventory.signature(apps)
            val elapsed = System.currentTimeMillis() - queueStore.appsSyncedAt()
            val stale = elapsed > BuildConfig.APPS_SYNC_HOURS * 3_600_000L
            if (!force && !stale && signature == queueStore.appsSignature()) return true
            api.putApps(AppsRequest(apps))
            queueStore.setAppsSignature(signature)
            true
        } catch (error: ApiException) {
            handleApiError(error, "apps")
            false
        } catch (error: Exception) {
            Log.d(TAG, "Apps sync failed: ${error.message}")
            false
        }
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
