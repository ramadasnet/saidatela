import Foundation
import DeviceActivity
import FamilyControls
import ManagedSettings
import SaidatelaCore

/// Registers the DeviceActivity schedules that drive the monitor extension:
/// - `saidatela.day`: 00:00-23:59 repeating interval carrying the usage threshold events,
/// - `saidatela.window`: today's allowed window (start/end callbacks),
/// - `saidatela.reactivate`: one-shot interval starting when a protection pause ends.
/// Lives in `Shared` because the monitor extension re-registers the activities from its own process at the
/// day boundary (offline rollover), when the cached plan no longer matches the registered thresholds.
final class ActivityScheduler {
    private let container: SharedContainer
    private let center = DeviceActivityCenter()
    private let log = CoreLog(category: "Activity")
    private let windowKey = "saidatela.monitoringWindow"

    // MARK: - Init

    init(container: SharedContainer) {
        self.container = container
    }

    // MARK: - Monitoring

    /// Applies the monitoring plan derived from a decision, only touching DeviceActivity when something changed
    /// (or always when `force` is set, e.g. after the app selections changed). A threshold is counted usage
    /// plus remaining allowance, so it stays put while counted usage rises and remaining falls by the same
    /// amount. Foreground time in this app is outside that counted domain and does move the thresholds,
    /// which is why a refresh after foreground usage restarts the day activity.
    func update(with decision: PolicyDecision, force: Bool = false) {
        let plan = ActivityPlanner.plan(for: decision)
        let clock = container.familyClock
        let store = container.store

        let storedThresholds = store.monitoringThresholds ?? []
        if force || storedThresholds != plan.thresholds || !isMonitoring(ActivityNames.day) {
            startDayActivity(plan: plan, clock: clock)
        }

        let storedWindow = store.read(TimeWindow.self, forKey: windowKey)
        if storedWindow != plan.window || (plan.window != nil && !isMonitoring(ActivityNames.window)) {
            startWindowActivity(plan.window, clock: clock)
        }
    }

    /// Whole day interval with the usage thresholds on the "counted" apps minus the always allowed ones.
    private func startDayActivity(plan: MonitoringPlan, clock: FamilyClock) {
        let name = DeviceActivityName(ActivityNames.day)
        center.stopMonitoring([name])

        let schedule = DeviceActivitySchedule(intervalStart: clock.scheduleComponents(plan.dayStart), intervalEnd: clock.scheduleComponents(plan.dayEnd, second: 59), repeats: true)

        var events: [DeviceActivityEvent.Name: DeviceActivityEvent] = [:]
        let counted = container.selections.selection(for: .counted)
        let allowAlways = container.selections.selection(for: .allowAlways)
        let apps = counted.applicationTokens.subtracting(allowAlways.applicationTokens)
        let categories = counted.categoryTokens
        let web = counted.webDomainTokens
        let hasTargets = !(apps.isEmpty && categories.isEmpty && web.isEmpty)

        if hasTargets {
            for threshold in plan.thresholds {
                events[DeviceActivityEvent.Name(threshold.name)] = DeviceActivityEvent(applications: apps, categories: categories, webDomains: web, threshold: Self.components(seconds: threshold.seconds))
            }
        } else if !plan.thresholds.isEmpty {
            log.warning("No 'counted' selection: usage thresholds cannot be registered, only foreground time is counted")
        }

        do {
            try center.startMonitoring(name, during: schedule, events: events)
            container.store.monitoringThresholds = hasTargets ? plan.thresholds : []
            log.info("Day activity started with \(events.count) thresholds")
        } catch {
            log.error("Could not start day activity: \(error.localizedDescription)")
        }
    }

    /// Allowed window interval (no events, only start/end callbacks).
    private func startWindowActivity(_ window: TimeWindow?, clock: FamilyClock) {
        let name = DeviceActivityName(ActivityNames.window)
        center.stopMonitoring([name])
        container.store.write(window, forKey: windowKey)
        guard let window = window else { return }
        // DeviceActivity requires at least 15 minutes between start and end.
        let durationSeconds: Int
        if window.spansMidnight {
            durationSeconds = (86400 - window.start.secondsSinceMidnight) + window.end.secondsSinceMidnight
        } else {
            durationSeconds = window.end.secondsSinceMidnight - window.start.secondsSinceMidnight
        }
        guard durationSeconds >= 15 * 60 else { return }
        let schedule = DeviceActivitySchedule(intervalStart: clock.scheduleComponents(window.start), intervalEnd: clock.scheduleComponents(window.end), repeats: true)
        do {
            try center.startMonitoring(name, during: schedule)
            log.info("Window activity started \(window.label)")
        } catch {
            log.error("Could not start window activity: \(error.localizedDescription)")
        }
    }

    // MARK: - Re-activation

    /// One-shot interval starting at `date` so the monitor extension re-applies shields when a pause ends.
    func scheduleReactivation(at date: Date) {
        let name = DeviceActivityName(ActivityNames.reactivate)
        center.stopMonitoring([name])
        let clock = container.familyClock
        // Intervals must last at least 15 minutes; only the start callback matters.
        let end = date.addingTimeInterval(30 * 60)
        let schedule = DeviceActivitySchedule(intervalStart: clock.fullComponents(date), intervalEnd: clock.fullComponents(end), repeats: false)
        do {
            try center.startMonitoring(name, during: schedule)
            log.info("Re-activation activity scheduled at \(JSONCoding.string(from: date))")
        } catch {
            log.error("Could not schedule re-activation: \(error.localizedDescription)")
        }
    }

    /// Cancels the pending re-activation interval.
    func cancelReactivation() {
        center.stopMonitoring([DeviceActivityName(ActivityNames.reactivate)])
    }

    // MARK: - Stop

    /// Stops every Saidatela activity (unlink).
    func stopAll() {
        center.stopMonitoring()
        container.store.monitoringThresholds = nil
        container.store.write(Optional<TimeWindow>.none, forKey: windowKey)
        log.info("All activities stopped")
    }

    // MARK: - Helpers

    private func isMonitoring(_ name: String) -> Bool {
        return center.activities.contains(DeviceActivityName(name))
    }

    /// Threshold as hour/minute/second components.
    private static func components(seconds: Int) -> DateComponents {
        var c = DateComponents()
        c.hour = seconds / 3600
        c.minute = (seconds % 3600) / 60
        c.second = seconds % 60
        return c
    }
}
