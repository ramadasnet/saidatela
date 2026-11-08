import AppKit
import CoreGraphics
import Foundation
import SaidatelaCore

/// Tracks the frontmost app every second: counts screen time while the child is active, closes blocked apps and
/// keeps the full screen overlay up while the whole Mac is blocked. Works from the cached state, so offline too.
@MainActor
final class Enforcer {
    private unowned let model: AppModel
    private let log = CoreLog(category: "Enforcer")
    private var timer: Timer?
    private var lastTick = Date()
    private var pendingSeconds: Double = 0
    private var screenLocked = false
    private var asleep = false
    private var closing: Set<pid_t> = []

    /// Bundle identifier of the frontmost app, reported in heartbeats.
    private(set) var foregroundAppId: String?

    init(model: AppModel) {
        self.model = model
    }

    func start() {
        guard timer == nil else { return }
        lastTick = Date()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.enforce(countUsage: true) }
        }
        let workspace = NSWorkspace.shared.notificationCenter
        workspace.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.enforce() }
        }
        workspace.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.asleep = true }
        }
        workspace.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.asleep = false
                self?.lastTick = Date()
            }
        }
        let distributed = DistributedNotificationCenter.default()
        distributed.addObserver(forName: Notification.Name("com.apple.screenIsLocked"), object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.screenLocked = true }
        }
        distributed.addObserver(forName: Notification.Name("com.apple.screenIsUnlocked"), object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.screenLocked = false
                self?.lastTick = Date()
            }
        }
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        model.overlay.hide()
    }

    /// Identifier used for app policies: the bundle identifier, or the executable name for bare binaries.
    static func appId(of app: NSRunningApplication) -> String? {
        return app.bundleIdentifier ?? app.executableURL?.lastPathComponent
    }

    /// Seconds since the last keyboard, mouse or trackpad event in this session.
    private var idleSeconds: TimeInterval {
        return CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!)
    }

    /// Re-evaluates the policy now. Only the timer counts usage; app switches enforce right away.
    func enforce(countUsage: Bool = false) {
        let now = Date()
        var elapsed: TimeInterval = 0
        if countUsage {
            elapsed = min(max(now.timeIntervalSince(lastTick), 0), 5)
            lastTick = now
        }
        let store = model.store
        guard model.isPaired, let state = store.deviceState else {
            model.overlay.hide()
            return
        }
        let clock = FamilyClock(identifier: state.timezone)
        var ledger = (store.usageLedger ?? UsageLedger(date: clock.localDate(now))).rolled(to: clock.localDate(now))
        var decision = PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, localProtection: store.localProtection, now: now))
        if decision.protection.expiredOverride {
            Task { await model.protection.reactivate(method: "auto") }
        }

        let front = NSWorkspace.shared.frontmostApplication
        foregroundAppId = front.flatMap(Self.appId)

        // Administrators can remove the protection, so like on Windows they are reported but not restricted.
        guard !model.isAdministrator else {
            model.overlay.hide()
            model.decision = decision
            return
        }

        let deviceReason = MacPolicy.deviceBlock(state: state, decision: decision)
        if let reason = deviceReason {
            model.overlay.show(.device(reason))
        } else {
            model.overlay.hideDeviceBlock()
        }

        if let front = front, let appId = foregroundAppId, front.processIdentifier != ProcessInfo.processInfo.processIdentifier {
            switch MacPolicy.evaluate(appId: appId, state: state, decision: decision, now: now) {
            case .allow(let countsUsage):
                let active = !screenLocked && !asleep && idleSeconds < model.settings.idleThreshold
                if countsUsage && active && deviceReason == nil {
                    pendingSeconds += elapsed
                }
            case .block(let reason):
                if deviceReason == nil { close(front, appId: appId, reason: reason) }
            }
        }

        let whole = Int(pendingSeconds)
        if whole > 0 {
            pendingSeconds -= Double(whole)
            ledger = ledger.adding(seconds: whole)
            decision = PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, localProtection: store.localProtection, now: now))
        }
        if store.usageLedger != ledger { store.usageLedger = ledger }

        let alerts = NotificationPlanner.allowanceAlerts(decision: decision, flags: store.notificationFlags ?? NotificationFlags(date: decision.date))
        if store.notificationFlags != alerts.flags { store.notificationFlags = alerts.flags }
        alerts.fire.forEach { model.notifier.post($0) }
        if model.decision != decision { model.decision = decision }
    }

    /// Schedules the window end notifications for today (after every state update).
    func scheduleWindowAlerts() {
        guard let state = model.store.deviceState, let decision = model.decision else { return }
        model.notifier.scheduleWindowAlerts(NotificationPlanner.windowAlerts(decision: decision, clock: FamilyClock(identifier: state.timezone), now: Date()))
    }

    /// Quits a blocked app (force quitting it when it refuses) and explains why on the overlay.
    private func close(_ app: NSRunningApplication, appId: String, reason: MacBlockReason) {
        let pid = app.processIdentifier
        let name = app.localizedName ?? appId
        model.overlay.show(.app(reason, appName: name))
        guard !closing.contains(pid) else { return }
        closing.insert(pid)
        log.info("Closing \(appId): \(reason.title)")
        model.notifier.postBlocked(reason, appName: name)
        app.hide()
        if !app.terminate() { app.forceTerminate() }
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 5_000_000_000)
            if !app.isTerminated { app.forceTerminate() }
            self?.closing.remove(pid)
        }
    }
}
