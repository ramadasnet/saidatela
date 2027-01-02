package com.saidatela.app

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import com.saidatela.app.data.api.DeviceApi
import com.saidatela.app.data.store.QueueStore
import com.saidatela.app.data.store.SecureStore
import com.saidatela.app.data.store.StateStore
import com.saidatela.app.data.store.UsageStore
import com.saidatela.app.data.store.saidatelaDataStore
import com.saidatela.app.domain.PolicyEngine
import com.saidatela.app.service.AndroidEnforcementHost
import com.saidatela.app.service.EnforcementController
import com.saidatela.app.service.ForegroundTracker
import com.saidatela.app.service.SettingsGuard
import com.saidatela.app.service.UsageSession
import com.saidatela.app.sync.EventReporter
import com.saidatela.app.sync.PairingManager
import com.saidatela.app.sync.ProtectionManager
import com.saidatela.app.sync.SyncManager
import com.saidatela.app.sync.Unlinker
import com.saidatela.app.system.AppInventory
import com.saidatela.app.system.BatteryCadence
import com.saidatela.app.system.ChildNotifications
import com.saidatela.app.system.DeviceInfoProvider
import com.saidatela.app.system.LocationReporter
import com.saidatela.app.system.NetworkSnapshot
import com.saidatela.app.system.PermissionChecker
import com.saidatela.app.system.ProtectionScheduler

/** Lightweight service locator wiring every component of the app. Initialised once from SaidatelaApp. */
object AppGraph {

    private lateinit var application: Application

    /** Application wide coroutine scope for background work not tied to a component. */
    val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** Refreshes and returns the network snapshot for a heartbeat; set by the monitor service while it runs. */
    @Volatile
    var networkSnapshotProvider: suspend () -> NetworkSnapshot = { NetworkSnapshot() }

    val secureStore: SecureStore by lazy { SecureStore(application) }
    val stateStore: StateStore by lazy { StateStore(application.saidatelaDataStore, scope) }
    val usageStore: UsageStore by lazy { UsageStore(application.saidatelaDataStore) }
    val queueStore: QueueStore by lazy { QueueStore(application.saidatelaDataStore) }

    val api: DeviceApi by lazy {
        DeviceApi(
            baseUrlProvider = { secureStore.apiBaseUrl },
            tokenProvider = { secureStore.deviceToken },
            appVersionProvider = { deviceInfo.appVersion },
            osVersionProvider = { deviceInfo.osVersion }
        )
    }

    val policyEngine: PolicyEngine by lazy { PolicyEngine() }
    val deviceInfo: DeviceInfoProvider by lazy { DeviceInfoProvider(application) }
    internal val batteryCadence = BatteryCadence()
    val permissions: PermissionChecker by lazy { PermissionChecker(application) }
    val notifications: ChildNotifications by lazy { ChildNotifications(application) }
    val inventory: AppInventory by lazy { AppInventory(application) }
    val scheduler: ProtectionScheduler by lazy { ProtectionScheduler(application) }
    val foreground: ForegroundTracker by lazy { ForegroundTracker() }
    val settingsGuard: SettingsGuard by lazy { SettingsGuard(application.getString(R.string.app_name), application.getString(R.string.accessibility_service_label), application.packageName) }

    val usageSession: UsageSession by lazy { UsageSession(usageStore, stateStore) }
    val enforcement: EnforcementController by lazy {
        EnforcementController(
            AndroidEnforcementHost(application, permissions, inventory, notifications),
            policyEngine,
            stateStore,
            usageSession,
            { location.enforcementFix },
            { settingsGuard.requestedPermission },
            { packageName -> settingsGuard.onForeground(packageName, application.packageName, foreground.isTransient(packageName)) },
            foreground::isTransient
        )
    }

    val unlinker: Unlinker by lazy { Unlinker(application, secureStore, stateStore, usageSession, queueStore, notifications, scheduler, permissions::resetAccessibilityConsent, enforcement, permissions::removeDeviceAdmin) }
    val events: EventReporter by lazy { EventReporter(api, queueStore) { unlinker.unlink("401 on events") } }
    val protection: ProtectionManager by lazy { ProtectionManager(application, api, stateStore, scheduler) { unlinker.unlink("401 on protection") } }
    val location: LocationReporter by lazy { LocationReporter(application, api, permissions, queueStore, scope, batteryCadence::intervalMillis) }
    val sync: SyncManager by lazy {
        SyncManager(application, scope, api, secureStore, stateStore, queueStore, usageSession, protection, events, notifications, inventory, location, enforcement, deviceInfo, foreground, unlinker, permissions) { networkSnapshotProvider() }
    }
    val pairing: PairingManager by lazy { PairingManager(application, api, secureStore, stateStore, deviceInfo, unlinker, sync) }

    /** Binds the graph to the application. */
    fun init(app: Application) {
        application = app
    }

    /** True once `init` ran. */
    val isInitialized: Boolean
        get() = ::application.isInitialized
}
