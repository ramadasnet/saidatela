import Foundation
import DeviceActivity
import FamilyControls
import ManagedSettings
import SaidatelaCore

/// Registers the DeviceActivity schedules that drive the monitor extension:
/// - `saidatela.day`: 00:00-23:59 repeating interval carrying the usage threshold events,
/// - `saidatela.window`: today's allowed window (start/end callbacks),
/// - `saidatela.reactivate`: one-shot interval starting when a protection pause ends,
/// - `saidatela.forceBlockEnd`: one-shot interval starting when a manual block lifts (offline expiry).
/// Lives in `Shared` because the monitor extension re-registers the activities from its own process at the
/// day boundary (offline rollover), when the cached plan no longer matches the registered thresholds.
///
/// (Re)registering an activity makes the DeviceActivity agent call the monitor extension synchronously
/// (interval end / start) while the registering call is still pending. Any `DeviceActivityCenter` call made
/// from inside such a callback deadlocks until the agent cancels the extension (~30 s), and the registering
/// process (often the app, on the main thread) hangs meanwhile. So the registered state is stored before
/// registering, `update` is a no-op when nothing changed, and the extension never touches DeviceActivity while
/// another registration is in progress.
final class ActivityScheduler {
    private let container: SharedContainer
    private let center = DeviceActivityCenter()
    private let log = CoreLog(category: "Activity")
    private let windowKey = "saidatela.monitoringWindow"
    private let registrationKey = "saidatela.activityRegistrationStartedAt"
    private let locationBoundariesKey = "saidatela.locationBoundaries"
    private let forceBlockEndKey = "saidatela.forceBlockEnd"
    /// True in the DeviceActivityMonitor extension, where DeviceActivity must not be called re-entrantly.
    private let runsInMonitorExtension: Bool

    /// After this delay a registration marker is considered stale (the registering process died mid-call).
    private static let registrationMarkerLifetime: TimeInterval = 90

    // MARK: - Init

    init(container: SharedContainer, runsInMonitorExtension: Bool = false) {
        self.container = container
        self.runsInMonitorExtension = runsInMonitorExtension
    }

    // MARK: - Monitoring

    func refresh(with decision: PolicyDecision, now: Date) {
        // Each registration below touches only its own activity name.
        let activities = registeredActivities()
        update(with: decision, force: false, activities: .some(activities))
        updateLocationBoundaries(now: now, protectionActive: decision.protection.active, activities: activities)
    }

    func update(with decision: PolicyDecision, force: Bool) {
        update(with: decision, force: force, activities: nil)
    }

    /// Applies the monitoring plan derived from a decision, only touching DeviceActivity when something changed
    /// (or always when `force` is set, e.g. after the app selections changed). A threshold is counted usage
    /// plus remaining allowance, so it stays put while counted usage rises and remaining falls by the same
    /// amount. Foreground time in this app is outside that counted domain and does move the thresholds,
    /// which is why a refresh after foreground usage restarts the day activity.
    /// `activities` is the registered set when the caller already fetched it; otherwise it is read only if a
    /// registration actually needs checking.
    private func update(with decision: PolicyDecision, force: Bool, activities prefetched: Set<DeviceActivityName>??) {
        if runsInMonitorExtension && registrationInProgress {
            log.info("Activity registration in progress in another process, monitoring left unchanged")
            return
        }

        let plan = ActivityPlanner.plan(for: decision)
        let clock = container.familyClock
        let store = container.store
        let targets = countedTargets()
        // Without "counted" apps no threshold event can be registered: compare against what is really
        // registered, otherwise every refresh would restart the day activity.
        let thresholds = targets.isEmpty ? [] : plan.thresholds
        var fetched = prefetched
        func activities() -> Set<DeviceActivityName>? {
            if let fetched { return fetched }
            let current = registeredActivities()
            fetched = .some(current)
            return current
        }

        // The extension only follows plan changes (day rollover). Checking the registered activities is
        // left to the app: it is an agent call too, and would deadlock inside a callback.
        if force || store.monitoringThresholds != thresholds || isMissing(ActivityNames.day, from: activities()) {
            registering {
                startDayActivity(plan: plan, thresholds: thresholds, targets: targets, clock: clock)
            }
        }

        let storedWindow = store.read(TimeWindow.self, forKey: windowKey)
        if storedWindow != plan.window || (plan.window != nil && isMissing(ActivityNames.window, from: activities())) {
            registering {
                startWindowActivity(plan.window, clock: clock)
            }
        }

        // The manual block lifts at `forceBlockedUntil`: wake the monitor extension then, so the shields
        // drop even while the device is offline. Rounded up so the callback never sees the block still on.
        let now = Date()
        let forceBlockEnd = store.deviceState.flatMap { $0.isForceBlocked(at: now) ? $0.forceBlockedUntil : nil }.map { Date(timeIntervalSince1970: ceil($0.timeIntervalSince1970)) }
        if store.read(Date.self, forKey: forceBlockEndKey) != forceBlockEnd || (forceBlockEnd != nil && isMissing(ActivityNames.forceBlockEnd, from: activities())) {
            registering {
                startForceBlockEndActivity(at: forceBlockEnd, clock: clock)
            }
        }
    }

    /// One-shot interval starting when the manual block lifts; only the start callback matters.
    private func startForceBlockEndActivity(at date: Date?, clock: FamilyClock) {
        let name = DeviceActivityName(ActivityNames.forceBlockEnd)
        container.store.write(date, forKey: forceBlockEndKey)
        center.stopMonitoring([name])
        guard let date else { return }
        // Intervals must last at least 15 minutes.
        let schedule = DeviceActivitySchedule(intervalStart: clock.fullComponents(date), intervalEnd: clock.fullComponents(date.addingTimeInterval(30 * 60)), repeats: false)
        do {
            try center.startMonitoring(name, during: schedule)
            log.info("Manual block end activity scheduled at \(JSONCoding.string(from: date))")
        } catch {
            container.store.write(Optional<Date>.none, forKey: forceBlockEndKey)
            log.error("Could not schedule manual block end: \(error.localizedDescription)")
        }
    }

    /// Whole day interval with the usage thresholds on the "counted" apps minus the always allowed ones.
    private func startDayActivity(plan: MonitoringPlan, thresholds: [UsageThreshold], targets: UsageTargets, clock: FamilyClock) {
        let name = DeviceActivityName(ActivityNames.day)
        center.stopMonitoring([name])

        let schedule = DeviceActivitySchedule(intervalStart: clock.scheduleComponents(plan.dayStart), intervalEnd: clock.scheduleComponents(plan.dayEnd, second: 59), repeats: true)

        var events: [DeviceActivityEvent.Name: DeviceActivityEvent] = [:]
        for threshold in thresholds {
            events[DeviceActivityEvent.Name(threshold.name)] = DeviceActivityEvent(applications: targets.applications, categories: targets.categories, webDomains: targets.webDomains, threshold: Self.components(seconds: threshold.seconds))
        }
        if targets.isEmpty && !plan.thresholds.isEmpty {
            log.warning("No 'counted' selection: usage thresholds cannot be registered, only foreground time is counted")
        }

        // Stored first: the callbacks fired while registering must already see the new state.
        container.store.monitoringThresholds = thresholds
        do {
            try center.startMonitoring(name, during: schedule, events: events)
            log.info("Day activity started with \(events.count) thresholds")
        } catch {
            container.store.monitoringThresholds = nil
            log.error("Could not start day activity: \(error.localizedDescription)")
        }
    }

    /// Allowed window interval (no events, only start/end callbacks).
    private func startWindowActivity(_ window: TimeWindow?, clock: FamilyClock) {
        let name = DeviceActivityName(ActivityNames.window)
        container.store.write(window, forKey: windowKey)
        center.stopMonitoring([name])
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

    /// Keep the next two boundaries armed: each uses a separate start callback, even for windows shorter
    /// than the 15-minute minimum interval. A third slot rechecks when an override or in-range fix expires.
    private func updateLocationBoundaries(now: Date, protectionActive: Bool, activities: Set<DeviceActivityName>?) {
        if runsInMonitorExtension && registrationInProgress { return }
        let store = container.store
        guard let state = store.deviceState else { return }
        let clock = container.familyClock
        let rules = state.restricted ? state.config.locationSchedules : []
        let stored = store.read([String: Date].self, forKey: locationBoundariesKey) ?? [:]
        let boundaries = rules.flatMap { $0.upcomingBoundaries(after: now, clock: clock) }
        var pending = Array(Set(boundaries).sorted().prefix(2))
        var desired: [String: Date] = [:]
        let boundaryNames = ["saidatela.location.0", "saidatela.location.1"]
        for name in boundaryNames {
            if let date = stored[name], let index = pending.firstIndex(of: date) {
                desired[name] = pending.remove(at: index)
            }
        }
        for name in boundaryNames where desired[name] == nil && !pending.isEmpty {
            desired[name] = pending.removeFirst()
        }
        let expiryName = "saidatela.location.expiry"
        let active = rules.filter { $0.isActive(at: now, clock: clock) }
        if let expiry = Self.locationOverrideExpiry(state.allowAllAppsUntil, rules: rules, now: now, clock: clock) {
            desired[expiryName] = expiry
        } else if protectionActive, !state.config.privacyMode, state.allowAllAppsUntil.map({ $0 <= now }) ?? true,
           !active.isEmpty, let fix = store.enforcementLocation, active.allSatisfy({ fix.isInside($0, now: now) }) {
            let expiry = stored[expiryName].flatMap { now < $0 && $0 <= fix.expiresAt ? $0 : nil } ?? fix.expiresAt
            // Round up: the callback must not see a still-valid fix after fullComponents truncates seconds.
            desired[expiryName] = Date(timeIntervalSince1970: ceil(expiry.timeIntervalSince1970))
        }
        for name in boundaryNames + [expiryName] {
            guard stored[name] != desired[name] || (desired[name] != nil && isMissing(name, from: activities)) else { continue }
            registering {
                let activity = DeviceActivityName(name)
                var registered = store.read([String: Date].self, forKey: locationBoundariesKey) ?? [:]
                registered[name] = desired[name]
                store.write(registered, forKey: locationBoundariesKey)
                guard let start = desired[name] else {
                    center.stopMonitoring([activity])
                    return
                }
                let end = start.addingTimeInterval(16 * 60)
                let schedule = DeviceActivitySchedule(intervalStart: clock.fullComponents(start), intervalEnd: clock.fullComponents(end), repeats: false)
                do {
                    try center.startMonitoring(activity, during: schedule)
                } catch {
                    registered.removeValue(forKey: name)
                    store.write(registered, forKey: locationBoundariesKey)
                    log.error("Could not schedule location policy recheck: \(error.localizedDescription)")
                }
            }
        }
    }

    static func locationOverrideExpiry(_ until: Date?, rules: [LocationSchedule], now: Date, clock: FamilyClock) -> Date? {
        guard let until, until > now, rules.contains(where: { $0.isActive(at: until, clock: clock) }) else { return nil }
        return Date(timeIntervalSince1970: ceil(until.timeIntervalSince1970))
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
        container.store.write(Optional<[String: Date]>.none, forKey: locationBoundariesKey)
        container.store.write(Optional<Date>.none, forKey: forceBlockEndKey)
        log.info("All activities stopped")
    }

    // MARK: - Helpers

    /// Apps, categories and web domains whose usage counts against the budget.
    private struct UsageTargets {
        let applications: Set<ApplicationToken>
        let categories: Set<ActivityCategoryToken>
        let webDomains: Set<WebDomainToken>

        var isEmpty: Bool {
            return applications.isEmpty && categories.isEmpty && webDomains.isEmpty
        }
    }

    /// The "counted" selection minus the always allowed apps.
    private func countedTargets() -> UsageTargets {
        let counted = container.selections.selection(for: .counted)
        let allowAlways = container.selections.selection(for: .allowAlways)
        return UsageTargets(applications: counted.applicationTokens.subtracting(allowAlways.applicationTokens), categories: counted.categoryTokens, webDomains: counted.webDomainTokens)
    }

    /// Marks a registration as in progress (shared with the extension) for the duration of `body`.
    private func registering(_ body: () -> Void) {
        container.store.write(Date(), forKey: registrationKey)
        defer { container.store.write(Optional<Date>.none, forKey: registrationKey) }
        body()
    }

    /// True while a process is (re)registering activities; stale markers are ignored.
    private var registrationInProgress: Bool {
        guard let startedAt = container.store.read(Date.self, forKey: registrationKey) else { return false }
        let age = Date().timeIntervalSince(startedAt)
        return age >= 0 && age < Self.registrationMarkerLifetime
    }

    private func registeredActivities() -> Set<DeviceActivityName>? {
        return runsInMonitorExtension ? nil : Set(center.activities)
    }

    private func isMissing(_ name: String, from activities: Set<DeviceActivityName>?) -> Bool {
        return activities?.contains(DeviceActivityName(name)) == false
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
