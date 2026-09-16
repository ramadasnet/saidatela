import Foundation
import BackgroundTasks
import ChapperoneCore

/// Periodic background sync with `BGAppRefreshTask` (at least every idle heartbeat interval, iOS permitting).
final class BackgroundRefreshService {
    private let settings: AppSettings
    private let sync: SyncService
    private let log = CoreLog(category: "BackgroundRefresh")

    // MARK: - Init

    init(settings: AppSettings, sync: SyncService) {
        self.settings = settings
        self.sync = sync
    }

    // MARK: - Registration

    /// Registers the task handler; must run before the app finishes launching.
    func register() {
        let registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: settings.backgroundRefreshTaskId, using: nil) { [weak self] task in
            guard let self = self, let refresh = task as? BGAppRefreshTask else {
                task.setTaskCompleted(success: false)
                return
            }
            self.handle(refresh)
        }
        if !registered {
            log.error("Could not register background task \(settings.backgroundRefreshTaskId) (check BGTaskSchedulerPermittedIdentifiers)")
        }
    }

    /// Schedules the next refresh.
    func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: settings.backgroundRefreshTaskId)
        request.earliestBeginDate = Date(timeIntervalSinceNow: settings.heartbeatIdleInterval)
        do {
            try BGTaskScheduler.shared.submit(request)
        } catch {
            log.warning("Could not schedule background refresh: \(error.localizedDescription)")
        }
    }

    // MARK: - Handling

    /// Runs a sync inside the task budget and reschedules.
    private func handle(_ task: BGAppRefreshTask) {
        schedule()
        let work = Task {
            await sync.sync(reason: "background-refresh")
            task.setTaskCompleted(success: true)
        }
        task.expirationHandler = {
            work.cancel()
            task.setTaskCompleted(success: false)
        }
    }
}
