package net.ramadasnet.saidatela

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import net.ramadasnet.saidatela.data.api.DeviceApi
import net.ramadasnet.saidatela.data.store.QueueStore
import net.ramadasnet.saidatela.data.store.SecureStore
import net.ramadasnet.saidatela.data.store.StateStore
import net.ramadasnet.saidatela.data.store.UsageStore
import net.ramadasnet.saidatela.data.store.saidatelaDataStore
import net.ramadasnet.saidatela.domain.PolicyEngine
import net.ramadasnet.saidatela.service.AndroidEnforcementHost
import net.ramadasnet.saidatela.service.EnforcementController
import net.ramadasnet.saidatela.service.ForegroundTracker
import net.ramadasnet.saidatela.service.SettingsGuard
import net.ramadasnet.saidatela.service.UsageSession
import net.ramadasnet.saidatela.sync.EventReporter
import net.ramadasnet.saidatela.sync.PairingManager
import net.ramadasnet.saidatela.sync.ProtectionManager
import net.ramadasnet.saidatela.sync.SyncManager
import net.ramadasnet.saidatela.sync.Unlinker
import net.ramadasnet.saidatela.system.AppInventory
import net.ramadasnet.saidatela.system.ChildNotifications
import net.ramadasnet.saidatela.system.DeviceInfoProvider
import net.ramadasnet.saidatela.system.LocationReporter
import net.ramadasnet.saidatela.system.NetworkSnapshot
import net.ramadasnet.saidatela.system.PermissionChecker
import net.ramadasnet.saidatela.system.ProtectionScheduler

/** Lightweight service locator wiring every component of the app. Initialised once from SaidatelaApp. */
object AppGraph {

    private lateinit var application: Application

    /** Application wide coroutine scope for background work not tied to a component. */
    val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** Provider of the latest network snapshot, set by the monitor service while it runs. */
    @Volatile
    var networkSnapshotProvider: () -> NetworkSnapshot = { NetworkSnapshot() }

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
    val permissions: PermissionChecker by lazy { PermissionChecker(application) }
    val notifications: ChildNotifications by lazy { ChildNotifications(application) }
    val inventory: AppInventory by lazy { AppInventory(application) }
    val scheduler: ProtectionScheduler by lazy { ProtectionScheduler(application) }
    val foreground: ForegroundTracker by lazy { ForegroundTracker() }
    val settingsGuard: SettingsGuard by lazy { SettingsGuard(application.getString(R.string.app_name), application.getString(R.string.accessibility_service_label)) }

    val usageSession: UsageSession by lazy { UsageSession(usageStore, stateStore) }
    val enforcement: EnforcementController by lazy {
        EnforcementController(AndroidEnforcementHost(application, permissions, inventory, notifications), policyEngine, stateStore, usageSession, { location.enforcementFix }) { settingsGuard.inGrace }
    }

    val unlinker: Unlinker by lazy { Unlinker(application, secureStore, stateStore, usageSession, queueStore, notifications, scheduler, enforcement) }
    val events: EventReporter by lazy { EventReporter(api, queueStore) { unlinker.unlink("401 on events") } }
    val protection: ProtectionManager by lazy { ProtectionManager(application, api, stateStore, scheduler) { unlinker.unlink("401 on protection") } }
    val location: LocationReporter by lazy { LocationReporter(application, api, permissions, queueStore, scope) }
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
