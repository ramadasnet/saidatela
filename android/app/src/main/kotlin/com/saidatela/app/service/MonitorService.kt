package com.saidatela.app.service

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.database.ContentObserver
import android.location.LocationManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import java.time.Instant
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import com.saidatela.app.AppGraph
import com.saidatela.app.BuildConfig
import com.saidatela.app.data.model.DeviceEvent
import com.saidatela.app.data.store.UsageStore
import com.saidatela.app.domain.AllowanceNotices
import com.saidatela.app.domain.Decision
import com.saidatela.app.domain.PolicyInput
import com.saidatela.app.domain.TimeRules
import com.saidatela.app.system.ChildNotifications
import com.saidatela.app.system.DeviceSettingsReader
import com.saidatela.app.system.NetworkMonitor
import com.saidatela.app.system.NetworkSnapshot
import com.saidatela.app.system.NextDns
import com.saidatela.app.system.UsageStatsForeground
import com.saidatela.app.work.WorkScheduler

/**
 * Foreground service that keeps the protection alive: counts screen time every second while the screen is on,
 * re-evaluates the foreground app, sends heartbeats, fires the child notifications, watches connectivity for
 * timeline events and observes package changes.
 */
class MonitorService : LifecycleService() {

    private val graph = AppGraph
    private lateinit var network: NetworkMonitor
    private lateinit var usageStatsForeground: UsageStatsForeground
    private var tickJob: Job? = null
    private var heartbeatJob: Job? = null
    private var lastHeartbeatTick: Long? = null
    private var lastPermissionCheck = 0L
    private var launcherPackages = emptySet<String>()
    private val foregroundNotification = ForegroundNotificationDeduper()
    private lateinit var deviceSettings: DeviceSettingsReader
    private val deviceSettingsMutex = Mutex()
    // Keeps Wi-Fi loss and connection updates of the last reported SSID in callback order.
    private val wifiMutex = Mutex()

    /** Mobile data has no broadcast: its global setting is observed instead (the periodic check covers other SIMs). */
    private val mobileDataObserver = object : ContentObserver(Handler(Looper.getMainLooper())) {
        override fun onChange(selfChange: Boolean) {
            lifecycleScope.launch { checkDeviceSettings() }
        }
    }

    /** Screen on / off and package change broadcasts. */
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> onScreenOn()
                Intent.ACTION_SCREEN_OFF -> onScreenOff()
                WifiManager.WIFI_STATE_CHANGED_ACTION, LocationManager.MODE_CHANGED_ACTION, LocationManager.PROVIDERS_CHANGED_ACTION ->
                    lifecycleScope.launch { checkDeviceSettings() }
                Intent.ACTION_PACKAGE_ADDED, Intent.ACTION_PACKAGE_REMOVED, Intent.ACTION_PACKAGE_REPLACED, Intent.ACTION_PACKAGE_CHANGED -> {
                    if (intent.getBooleanExtra(Intent.EXTRA_REPLACING, false) && intent.action != Intent.ACTION_PACKAGE_REPLACED) return
                    graph.sync.invalidateAppInventory()
                    launcherPackages = graph.inventory.launcherPackages()
                    WorkScheduler.enqueueAppsSync(context)
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        startAsForeground()

        network = NetworkMonitor(
            context = this,
            onWifiConnected = { ssid, at -> lifecycleScope.launch { reportWifi(ssid, at) } },
            onWifiLost = { lifecycleScope.launch { wifiMutex.withLock { graph.queueStore.clearLastSsid() } } },
            onVpnConnected = { name ->
                lifecycleScope.launch {
                    if (graph.stateStore.current?.config?.privacyMode != true) {
                        graph.events.record(DeviceEvent.VPN_CONNECTED, mapOf("name" to name))
                    }
                }
            },
            trackPrivateDns = { NextDns.enabledCode(graph.stateStore.current?.config?.nextDns) != null }
        )
        usageStatsForeground = UsageStatsForeground(this)
        launcherPackages = graph.inventory.launcherPackages()
        deviceSettings = DeviceSettingsReader(this)
        // Every heartbeat (tick, screen off, request, idle worker, push) re-reads the network on the main thread first.
        graph.networkSnapshotProvider = {
            withContext(Dispatchers.Main.immediate) {
                network.refresh()
                network.snapshot.value
            }
        }

        registerReceivers()
        network.start()

        lifecycleScope.launch {
            graph.usageSession.restore()
            graph.stateStore.read()?.let { graph.sync.syncDns(it) }
            if (isScreenInteractive()) onScreenOn() else onScreenOff()
        }

        // Runs on its own so a slow settings check never delays monitoring startup.
        lifecycleScope.launch { checkDeviceSettings() }

        lifecycleScope.launch {
            graph.stateStore.state.map { NextDns.enabledCode(it?.config?.nextDns) }.distinctUntilChanged().collect {
                network.refreshPrivateDns()
            }
        }

        lifecycleScope.launch {
            network.snapshot.map { it.privateDnsNetwork }.distinctUntilChanged().collect {
                val state = graph.stateStore.read() ?: return@collect
                if (NextDns.enabledCode(state.config.nextDns) == null) return@collect
                graph.sync.syncDns(state)
            }
        }

        // Refresh the block screen and the persistent notification whenever the state changes. Re-checking the
        // warnings here also delivers them while the screen is off (cross device usage can cross a threshold).
        lifecycleScope.launch {
            graph.stateStore.state.collectLatest { state ->
                syncLocationScheduleTracking()
                graph.enforcement.refreshActiveBlock()
                if (state != null) {
                    startAsForeground(state.protection.active)
                    graph.location.syncAutoTracking(state.config.autoLocation)
                    checkNotifications()
                }
            }
        }
        lifecycleScope.launch {
            graph.protection.changes.collectLatest {
                graph.enforcement.refreshActiveBlock()
                graph.foreground.current.value?.let { pkg -> graph.enforcement.onForeground(pkg) }
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        if (!graph.secureStore.isPaired) {
            stopSelf()
            return START_NOT_STICKY
        }
        when (intent?.action) {
            ACTION_HEARTBEAT -> lifecycleScope.launch { graph.sync.heartbeat("request") }
            ACTION_REFRESH_NOTIFICATION -> startAsForeground()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        tickJob?.cancel()
        graph.sync.setAppInventoryObserverActive(false)
        runCatching { unregisterReceiver(receiver) }
        runCatching { contentResolver.unregisterContentObserver(mobileDataObserver) }
        network.stop()
        graph.location.syncAutoTracking(false)
        graph.location.syncEnforcementTracking(false)
        graph.networkSnapshotProvider = { NetworkSnapshot() }
        super.onDestroy()
    }

    /** Promotes the service to foreground with the persistent notification. */
    private fun startAsForeground(protectionActive: Boolean = graph.stateStore.current?.protection?.active ?: true) {
        try {
            foregroundNotification.postIfChanged(protectionActive, graph.permissions.areNotificationsEnabled()) {
                val notification = graph.notifications.monitorNotification(protectionActive)
                if (Build.VERSION.SDK_INT >= 34) {
                    ServiceCompat.startForeground(this, ChildNotifications.ID_MONITOR, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
                } else {
                    startForeground(ChildNotifications.ID_MONITOR, notification)
                }
            }
        } catch (error: Exception) {
            Log.w(TAG, "startForeground failed: ${error.message}")
        }
    }

    /** Registers the screen and package broadcasts (package broadcasts must be registered at runtime). */
    private fun registerReceivers() {
        val screenFilter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        ContextCompat.registerReceiver(this, receiver, screenFilter, ContextCompat.RECEIVER_NOT_EXPORTED)

        val packageFilter = IntentFilter().apply {
            addAction(Intent.ACTION_PACKAGE_ADDED)
            addAction(Intent.ACTION_PACKAGE_REMOVED)
            addAction(Intent.ACTION_PACKAGE_REPLACED)
            addAction(Intent.ACTION_PACKAGE_CHANGED)
            addDataScheme("package")
        }
        ContextCompat.registerReceiver(this, receiver, packageFilter, ContextCompat.RECEIVER_NOT_EXPORTED)

        val settingsFilter = IntentFilter().apply {
            addAction(WifiManager.WIFI_STATE_CHANGED_ACTION)
            addAction(LocationManager.MODE_CHANGED_ACTION)
            addAction(LocationManager.PROVIDERS_CHANGED_ACTION)
        }
        ContextCompat.registerReceiver(this, receiver, settingsFilter, ContextCompat.RECEIVER_NOT_EXPORTED)
        runCatching { contentResolver.registerContentObserver(Settings.Global.getUriFor(MOBILE_DATA_SETTING), false, mobileDataObserver) }
        graph.sync.setAppInventoryObserverActive(true)
    }

    /** Screen on: start the one second tick loop. */
    private fun onScreenOn() {
        graph.foreground.screenOn = true
        if (tickJob?.isActive == true) return
        tickJob = lifecycleScope.launch {
            while (isActive) {
                try {
                    tick()
                } catch (error: Exception) {
                    Log.w(TAG, "Tick failed: ${error.message}")
                }
                delay(TICK_MILLIS)
            }
        }
    }

    /** Screen off: stop counting and persist. */
    private fun onScreenOff() {
        graph.foreground.screenOn = false
        graph.location.syncEnforcementTracking(false)
        tickJob?.cancel()
        tickJob = null
        graph.usageSession.setCounting(false)
        graph.enforcement.clearActiveBlock()
        graph.settingsGuard.finishPermissionRequest()
        lifecycleScope.launch {
            sampleApp(null)
            graph.usageSession.persist()
            graph.sync.heartbeat("screen-off")
        }
    }

    /** One second of monitoring: foreground, counting, block re-evaluation, notifications and heartbeats. */
    private suspend fun tick() {
        syncLocationScheduleTracking()
        val usage = graph.usageSession
        usage.tick()

        // Foreground package: accessibility service when connected, UsageStats otherwise.
        val accessibilityConnected = graph.foreground.accessibilityConnected
        val foregroundPackage = if (accessibilityConnected) {
            graph.foreground.current.value
        } else {
            usageStatsForeground.current()?.also { graph.foreground.update(it) }
        }

        val locked = isKeyguardLocked()
        val usagePackage = if (accessibilityConnected) graph.foreground.usagePackage() else foregroundPackage
        sampleApp(usagePackage?.takeIf {
            !locked && it != packageName && it !in launcherPackages &&
                it.length <= 200 && it !in PolicyInput.DEFAULT_EXEMPT_PACKAGES
        })
        if (locked) graph.settingsGuard.finishPermissionRequest()
        val decision = graph.enforcement.onForegroundTick(foregroundPackage.takeUnless { locked })

        // Other visible app windows (split screen, picture-in-picture, desktop windowing on Googlebooks):
        // a blocked app staying visible without focus is bounced too, and a visible app still consumes the
        // allowance while unfocused. On a single-window phone this set holds only the foreground app.
        var visibleCounts = false
        if (graph.foreground.accessibilityConnected && !locked) {
            for (pkg in graph.foreground.visible.value) {
                if (pkg == foregroundPackage) continue
                when (val visibleDecision = graph.enforcement.evaluate(pkg)) {
                    is Decision.Block -> graph.enforcement.block(pkg, visibleDecision.reason)
                    is Decision.Allow -> if (visibleDecision.countsUsage) visibleCounts = true
                }
            }
        }

        // Count whenever an app in front is allowed and consumes allowance. The active block must not gate this:
        // after any block event the block stays up while exempt packages (launcher, block screen) are in front, and
        // the child could otherwise use allowed apps for free until the next screen off.
        val counts = (decision is Decision.Allow && decision.countsUsage) || visibleCounts
        usage.setCounting(counts)

        val now = System.currentTimeMillis()

        // Reactivation fallback in case the alarm did not fire.
        graph.protection.reactivateIfDue(useCachedState = true)

        // Permissions: every heartbeat interval.
        if (now - lastPermissionCheck >= PERMISSION_CHECK_MILLIS) {
            lastPermissionCheck = now
            checkPermissions()
            // Launched apart so a slow event upload never delays the one second tick.
            lifecycleScope.launch { checkDeviceSettings() }
        }

        checkNotifications()

        val elapsed = SystemClock.elapsedRealtime()
        val heartbeatInterval = graph.batteryCadence.intervalMillis(BuildConfig.HEARTBEAT_ACTIVE_SECONDS * 1_000L)
        if (lastHeartbeatTick?.let { elapsed - it < heartbeatInterval } != true && heartbeatJob?.isActive != true) {
            lastHeartbeatTick = elapsed
            heartbeatJob = lifecycleScope.launch {
                graph.sync.heartbeat("tick")
                graph.sync.syncApps(force = false)
            }
        }
    }

    private suspend fun sampleApp(appId: String?) {
        if (!graph.secureStore.isPaired) return
        val tracking = graph.stateStore.current?.config?.privacyMode == false
        val used = graph.usageSession.sampleApp(appId.takeIf { tracking }, graph.foreground.focusGeneration) ?: return
        if (tracking) {
            graph.queueStore.enqueueEvent(DeviceEvent(
                type = DeviceEvent.APP_USED,
                at = Instant.now().toString(),
                data = mapOf("appId" to used, "name" to graph.inventory.label(used).take(120))
            ))
            lifecycleScope.launch { graph.events.flush() }
        }
    }

    private fun syncLocationScheduleTracking() {
        val state = graph.stateStore.current
        val enabled = state != null && graph.foreground.screenOn && state.restricted && state.protection.active && !state.config.privacyMode &&
            state.config.locationSchedules.isNotEmpty() && TimeRules.now(state.timezone).let { now ->
                state.config.locationSchedules.any { rule -> TimeRules.isScheduleActive(rule.days, rule.start, rule.end, now) }
            }
        graph.location.syncEnforcementTracking(enabled)
    }

    /** Shows / clears the "protection incomplete" alert when permissions need repair. */
    private fun checkPermissions() {
        val incomplete = graph.enforcement.refreshPermissions()
        val state = graph.stateStore.current
        if (incomplete && state != null && state.protection.active && state.restricted) {
            graph.notifications.showProtectionIncomplete()
        } else {
            graph.notifications.cancelProtectionIncomplete()
        }
    }

    /** Allowance and window warnings (each threshold once per family day, also when the value jumped past a range). */
    private suspend fun checkNotifications() {
        val state = graph.stateStore.current ?: return
        if (!state.protection.active) return
        val allowance = graph.enforcement.effectiveAllowance(state) ?: return
        val date = allowance.date
        val store = graph.usageStore

        allowance.remainingSeconds?.let { remaining ->
            // Independent checks: every crossed threshold warns exactly once per day, even when the remaining time
            // jumped from above 15 min to below 5 min in a single step (most urgent one ends on top).
            val (warn15, warn5) = AllowanceNotices.crossed(remaining)
            // Zero is included: a sync that consumes the last of the allowance must still warn while the screen is off.
            if (warn15) {
                if (store.markNotified(date, UsageStore.FLAG_ALLOWANCE_15)) graph.notifications.showAllowanceWarning(fiveMinutes = false)
            }
            if (warn5) {
                if (store.markNotified(date, UsageStore.FLAG_ALLOWANCE_5)) graph.notifications.showAllowanceWarning(fiveMinutes = true)
            }
        }

        val now = TimeRules.now(state.timezone)
        TimeRules.secondsUntilWindowEnd(allowance.window, now.toLocalTime())?.let { seconds ->
            if (seconds in 1..(15 * 60)) {
                if (store.markNotified(date, UsageStore.FLAG_WINDOW_15)) graph.notifications.showWindowWarning(fiveMinutes = false)
            }
            if (seconds in 1..(5 * 60)) {
                if (store.markNotified(date, UsageStore.FLAG_WINDOW_5)) graph.notifications.showWindowWarning(fiveMinutes = true)
            }
        }
    }

    /**
     * Records a wifi_connected event when the SSID differs from the last reported one. Losing Wi-Fi clears the last
     * reported SSID, so a reconnection to the same network is reported too (the server uses it to confirm outages).
     */
    private suspend fun reportWifi(ssid: String, at: Instant) {
        wifiMutex.withLock {
            if (graph.stateStore.current?.config?.privacyMode == true) return
            if (graph.queueStore.lastSsid() == ssid) return
            graph.events.enqueue(DeviceEvent.WIFI_CONNECTED, mapOf("ssid" to ssid), at)
            graph.queueStore.setLastSsid(ssid)
        }
        graph.events.flush()
    }

    /**
     * Records a `setting_changed` event for each device setting (location, Wi-Fi, mobile data) whose state differs
     * from the last one seen. The first read only stores the baseline, and privacy mode records nothing. Events are
     * only queued under the lock; sending them happens afterwards in its own coroutine, so network I/O never holds
     * the lock. Privacy mode comes from the persisted state, which is set even before the in-memory state is loaded.
     */
    private suspend fun checkDeviceSettings() {
        val queued = deviceSettingsMutex.withLock {
            val privacyMode = graph.stateStore.read()?.config?.privacyMode == true
            var queued = false
            for ((setting, on) in deviceSettings.read()) {
                val last = graph.queueStore.deviceSetting(setting)
                if (last == on) continue
                graph.queueStore.setDeviceSetting(setting, on)
                if (last != null && !privacyMode) {
                    graph.events.enqueue(DeviceEvent.SETTING_CHANGED, mapOf("setting" to setting, "state" to if (on) "on" else "off"))
                    queued = true
                }
            }
            queued
        }
        if (queued) lifecycleScope.launch { graph.events.flush() }
    }

    /** True when the screen is on. */
    private fun isScreenInteractive(): Boolean = (getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive

    /** True while the lock screen is showing. */
    private fun isKeyguardLocked(): Boolean = (getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked

    companion object {
        private const val TAG = "MonitorService"
        private const val TICK_MILLIS = 1_000L
        private const val PERMISSION_CHECK_MILLIS = 60_000L
        private const val MOBILE_DATA_SETTING = "mobile_data"
        private const val ACTION_REFRESH_NOTIFICATION = "com.saidatela.app.action.REFRESH_NOTIFICATION"
        const val ACTION_HEARTBEAT = "com.saidatela.app.action.HEARTBEAT"

        /** Starts the service in the foreground (no-op when not paired). */
        fun start(context: Context) = start(context, null)

        fun refreshNotification(context: Context) = start(context, ACTION_REFRESH_NOTIFICATION)

        private fun start(context: Context, action: String?) {
            if (!AppGraph.secureStore.isPaired) return
            val intent = Intent(context, MonitorService::class.java).setAction(action)
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (error: Exception) {
                Log.w(TAG, "Could not start the monitor service: ${error.message}")
                WorkScheduler.schedule(context)
            }
        }

        /** Asks the running service for an immediate heartbeat. */
        fun requestHeartbeat(context: Context) {
            if (!AppGraph.secureStore.isPaired) return
            val intent = Intent(context, MonitorService::class.java).setAction(ACTION_HEARTBEAT)
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (error: Exception) {
                Log.d(TAG, "Heartbeat request failed: ${error.message}")
            }
        }
    }
}

internal class ForegroundNotificationDeduper {
    private var lastPosted: Pair<Boolean, Boolean>? = null

    fun postIfChanged(protectionActive: Boolean, notificationsEnabled: Boolean, post: () -> Unit) {
        val key = protectionActive to notificationsEnabled
        if (key == lastPosted) return
        post()
        lastPosted = key
    }
}
