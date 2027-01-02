package com.saidatela.app

import android.app.Application
import kotlinx.coroutines.launch
import com.saidatela.app.service.MonitorService
import com.saidatela.app.work.WorkScheduler

/** Application entry point: builds the dependency graph and resumes protection when the device is paired. */
class SaidatelaApp : Application() {

    override fun onCreate() {
        super.onCreate()
        AppGraph.init(this)
        AppGraph.notifications // create the notification channels early
        AppGraph.batteryCadence.start(this) {
            if (AppGraph.secureStore.isPaired) {
                WorkScheduler.scheduleHeartbeat(this)
                AppGraph.location.refreshAutoTrackingCadence()
            }
        }

        if (AppGraph.secureStore.isPaired) {
            WorkScheduler.schedule(this)
            AppGraph.scope.launch {
                // Make sure the reactivation alarm matches the persisted protection state after a process restart.
                AppGraph.stateStore.read()?.let { AppGraph.protection.syncAlarm(it.protection) }
                AppGraph.protection.reactivateIfDue()
            }
            MonitorService.start(this)
        } else {
            AppGraph.unlinker.retryPendingDeviceAdminRemoval()
        }
    }
}
