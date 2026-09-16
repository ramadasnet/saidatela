package net.ramadasnet.chapperone

import android.app.Application
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.service.MonitorService
import net.ramadasnet.chapperone.work.WorkScheduler

/** Application entry point: builds the dependency graph and resumes protection when the device is paired. */
class ChapperoneApp : Application() {

    override fun onCreate() {
        super.onCreate()
        AppGraph.init(this)
        AppGraph.notifications // create the notification channels early

        if (AppGraph.secureStore.isPaired) {
            WorkScheduler.schedule(this)
            AppGraph.scope.launch {
                // Make sure the reactivation alarm matches the persisted protection state after a process restart.
                AppGraph.stateStore.read()?.let { AppGraph.protection.syncAlarm(it.protection) }
                AppGraph.protection.reactivateIfDue()
            }
            MonitorService.start(this)
        }
    }
}
