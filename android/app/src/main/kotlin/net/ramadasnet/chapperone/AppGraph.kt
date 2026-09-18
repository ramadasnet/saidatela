package net.ramadasnet.chapperone

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import net.ramadasnet.chapperone.data.api.DeviceApi
import net.ramadasnet.chapperone.data.store.QueueStore
import net.ramadasnet.chapperone.data.store.SecureStore
import net.ramadasnet.chapperone.data.store.StateStore
import net.ramadasnet.chapperone.data.store.UsageStore
import net.ramadasnet.chapperone.data.store.chapperoneDataStore
import net.ramadasnet.chapperone.domain.PolicyEngine
import net.ramadasnet.chapperone.service.EnforcementController
import net.ramadasnet.chapperone.service.ForegroundTracker
import net.ramadasnet.chapperone.service.SettingsGuard
import net.ramadasnet.chapperone.service.UsageSession
import net.ramadasnet.chapperone.sync.EventReporter
import net.ramadasnet.chapperone.sync.PairingManager
import net.ramadasnet.chapperone.sync.ProtectionManager
import net.ramadasnet.chapperone.sync.SyncManager
import net.ramadasnet.chapperone.sync.Unlinker
import net.ramadasnet.chapperone.system.AppInventory
import net.ramadasnet.chapperone.system.ChildNotifications
import net.ramadasnet.chapperone.system.DeviceInfoProvider
import net.ramadasnet.chapperone.system.LocationReporter
import net.ramadasnet.chapperone.system.NetworkSnapshot
import net.ramadasnet.chapperone.system.PermissionChecker
import net.ramadasnet.chapperone.system.ProtectionScheduler

/** Lightweight service locator wiring every component of the app. Initialised once from ChapperoneApp. */
object AppGraph {

    private lateinit var application: Application

    /** Application wide coroutine scope for background work not tied to a component. */
    val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** Provider of the latest network snapshot, set by the monitor service while it runs. */
    @Volatile
    var networkSnapshotProvider: () -> NetworkSnapshot = { NetworkSnapshot() }

    val secureStore: SecureStore by lazy { SecureStore(application) }
    val stateStore: StateStore by lazy { StateStore(application.chapperoneDataStore, scope) }
    val usageStore: UsageStore by lazy { UsageStore(application.chapperoneDataStore) }
    val queueStore: QueueStore by lazy { QueueStore(application.chapperoneDataStore) }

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
    val enforcement: EnforcementController by lazy { EnforcementController(application, policyEngine, stateStore, usageSession, permissions, inventory) }

    val unlinker: Unlinker by lazy { Unlinker(application, secureStore, stateStore, usageStore, queueStore, notifications, scheduler, enforcement) }
    val events: EventReporter by lazy { EventReporter(api, queueStore) { unlinker.unlink("401 on events") } }
    val protection: ProtectionManager by lazy { ProtectionManager(api, secureStore, stateStore, queueStore, scheduler) { unlinker.unlink("401 on protection") } }
    val location: LocationReporter by lazy { LocationReporter(application, api, permissions) }
    val sync: SyncManager by lazy {
        SyncManager(application, api, secureStore, stateStore, queueStore, usageSession, protection, events, notifications, inventory, location, enforcement, deviceInfo, foreground, unlinker) { networkSnapshotProvider() }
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
