package net.ramadasnet.chapperone.service

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.PowerManager
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.BuildConfig
import net.ramadasnet.chapperone.data.model.DeviceEvent
import net.ramadasnet.chapperone.data.store.UsageStore
import net.ramadasnet.chapperone.domain.Decision
import net.ramadasnet.chapperone.domain.TimeRules
import net.ramadasnet.chapperone.system.ChildNotifications
import net.ramadasnet.chapperone.system.NetworkMonitor
import net.ramadasnet.chapperone.system.NetworkSnapshot
import net.ramadasnet.chapperone.system.UsageStatsForeground
import net.ramadasnet.chapperone.work.WorkScheduler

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
    private var lastHeartbeatTick = 0L
    private var lastPermissionCheck = 0L

    /** Screen on / off and package change broadcasts. */
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> onScreenOn()
                Intent.ACTION_SCREEN_OFF -> onScreenOff()
                Intent.ACTION_PACKAGE_ADDED, Intent.ACTION_PACKAGE_REMOVED, Intent.ACTION_PACKAGE_REPLACED -> {
                    if (intent.getBooleanExtra(Intent.EXTRA_REPLACING, false) && intent.action != Intent.ACTION_PACKAGE_REPLACED) return
                    lifecycleScope.launch { graph.sync.syncApps(force = true) }
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        startAsForeground()

        network = NetworkMonitor(
            context = this,
            onWifiConnected = { ssid -> lifecycleScope.launch { reportWifi(ssid) } },
            onVpnConnected = { name -> lifecycleScope.launch { graph.events.record(DeviceEvent.VPN_CONNECTED, mapOf("name" to name)) } }
        )
        usageStatsForeground = UsageStatsForeground(this)
        graph.networkSnapshotProvider = { network.snapshot.value }

        registerReceivers()
        network.start()

        lifecycleScope.launch {
            graph.usageSession.restore()
            graph.stateStore.read()?.let { graph.sync.syncDns(it) }
            if (isScreenInteractive()) onScreenOn() else onScreenOff()
        }

        // Refresh the block screen and the persistent notification whenever the state changes.
        lifecycleScope.launch {
            graph.stateStore.state.collectLatest { state ->
                graph.enforcement.refreshActiveBlock()
                if (state != null) {
                    startAsForeground(state.protection.active)
                    graph.sync.syncDns(state)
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
        if (intent?.action == ACTION_HEARTBEAT) {
            lifecycleScope.launch { graph.sync.heartbeat("request") }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        tickJob?.cancel()
        runCatching { unregisterReceiver(receiver) }
        network.stop()
        graph.networkSnapshotProvider = { NetworkSnapshot() }
        super.onDestroy()
    }

    /** Promotes the service to foreground with the persistent notification. */
    private fun startAsForeground(protectionActive: Boolean = graph.stateStore.current?.protection?.active ?: true) {
        val notification = graph.notifications.monitorNotification(protectionActive)
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                ServiceCompat.startForeground(this, ChildNotifications.ID_MONITOR, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(ChildNotifications.ID_MONITOR, notification)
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
            addDataScheme("package")
        }
        ContextCompat.registerReceiver(this, receiver, packageFilter, ContextCompat.RECEIVER_NOT_EXPORTED)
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
        tickJob?.cancel()
        tickJob = null
        graph.usageSession.setCounting(false)
        graph.enforcement.clearActiveBlock()
        lifecycleScope.launch {
            graph.usageSession.persist()
            graph.sync.heartbeat("screen-off")
        }
    }

    /** One second of monitoring: foreground, counting, block re-evaluation, notifications and heartbeats. */
    private suspend fun tick() {
        val usage = graph.usageSession
        usage.tick()

        // Foreground package: accessibility service when connected, UsageStats otherwise.
        val foregroundPackage = if (graph.foreground.accessibilityConnected) {
            graph.foreground.current.value
        } else {
            usageStatsForeground.current()?.also { graph.foreground.update(it) }
        }

        val locked = isKeyguardLocked()
        val decision = if (foregroundPackage != null && !locked) graph.enforcement.onForeground(foregroundPackage) else null
        val counts = decision is Decision.Allow && decision.countsUsage && graph.enforcement.activeBlock.value == null
        usage.setCounting(counts)

        val now = System.currentTimeMillis()

        // Reactivation fallback in case the alarm did not fire.
        graph.protection.reactivateIfDue()

        // Permissions: every heartbeat interval.
        if (now - lastPermissionCheck >= PERMISSION_CHECK_MILLIS) {
            lastPermissionCheck = now
            checkPermissions()
        }

        checkNotifications()

        if (now - lastHeartbeatTick >= BuildConfig.HEARTBEAT_ACTIVE_SECONDS * 1000L) {
            lastHeartbeatTick = now
            network.refresh()
            graph.sync.heartbeat("tick")
            graph.sync.syncApps(force = false)
        }
    }

    /** Shows / clears the "protection incomplete" alert depending on the required permissions. */
    private fun checkPermissions() {
        val incomplete = graph.enforcement.refreshPermissions()
        val protectionActive = graph.stateStore.current?.protection?.active ?: false
        if (incomplete && protectionActive && graph.stateStore.current != null) {
            graph.notifications.showProtectionIncomplete()
        } else {
            graph.notifications.cancelProtectionIncomplete()
        }
    }

    /** Allowance and window warnings (once each per family day). */
    private suspend fun checkNotifications() {
        val state = graph.stateStore.current ?: return
        if (!state.protection.active) return
        val allowance = graph.enforcement.effectiveAllowance(state) ?: return
        val date = allowance.date
        val store = graph.usageStore

        allowance.remainingSeconds?.let { remaining ->
            if (remaining in 1 until 5 * 60) {
                if (store.markNotified(date, UsageStore.FLAG_ALLOWANCE_5)) graph.notifications.showAllowanceWarning(fiveMinutes = true)
            } else if (remaining in 1 until 15 * 60) {
                if (store.markNotified(date, UsageStore.FLAG_ALLOWANCE_15)) graph.notifications.showAllowanceWarning(fiveMinutes = false)
            }
        }

        val now = TimeRules.now(state.timezone)
        TimeRules.secondsUntilWindowEnd(allowance.window, now.toLocalTime())?.let { seconds ->
            if (seconds in 1 until 5 * 60) {
                if (store.markNotified(date, UsageStore.FLAG_WINDOW_5)) graph.notifications.showWindowWarning(fiveMinutes = true)
            } else if (seconds in 1 until 15 * 60) {
                if (store.markNotified(date, UsageStore.FLAG_WINDOW_15)) graph.notifications.showWindowWarning(fiveMinutes = false)
            }
        }
    }

    /** Records a wifi_connected event when the SSID differs from the last reported one. */
    private suspend fun reportWifi(ssid: String) {
        if (graph.queueStore.lastSsid() == ssid) return
        graph.queueStore.setLastSsid(ssid)
        graph.events.record(DeviceEvent.WIFI_CONNECTED, mapOf("ssid" to ssid))
    }

    /** True when the screen is on. */
    private fun isScreenInteractive(): Boolean = (getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive

    /** True while the lock screen is showing. */
    private fun isKeyguardLocked(): Boolean = (getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked

    companion object {
        private const val TAG = "MonitorService"
        private const val TICK_MILLIS = 1_000L
        private const val PERMISSION_CHECK_MILLIS = 60_000L
        const val ACTION_HEARTBEAT = "net.ramadasnet.chapperone.action.HEARTBEAT"

        /** Starts the service in the foreground (no-op when not paired). */
        fun start(context: Context) {
            if (!AppGraph.secureStore.isPaired) return
            val intent = Intent(context, MonitorService::class.java)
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
