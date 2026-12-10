import SaidatelaCore
import XCTest

final class MacPolicyTests: XCTestCase {
    private let now = ISO8601DateFormatter().date(from: "2026-03-04T12:00:00Z")!

    private func state(apps: [AppPolicyEntry] = [], window: TimeWindow? = nil, schedules: [Schedule] = [], system: SystemConfig = SystemConfig(), remaining: Int? = 3600, protectionActive: Bool = true, restricted: Bool = true, allowAllUntil: Date? = nil) -> DeviceState {
        var limits: [Weekday: Int?] = [:]
        var windows: [Weekday: TimeWindow?] = [:]
        for day in Weekday.allCases {
            limits[day] = remaining.map { _ in 120 }
            windows[day] = window
        }
        let config = DeviceConfig(dailyLimitMinutes: limits, windows: windows, apps: apps, system: system, schedules: schedules)
        let allowance = Allowance(date: LocalDate(year: 2026, month: 3, day: 4), dailyLimitSeconds: remaining.map { _ in 7200 }, extraSeconds: 0, usedSeconds: remaining.map { 7200 - $0 } ?? 0, remainingSeconds: remaining, holiday: false)
        return DeviceState(revision: "1", serverTime: now, timezone: "UTC", device: DeviceInfo(id: "d", name: "Mac", platform: "macos", childId: "c", childName: "Lia"), protection: ProtectionState(active: protectionActive), restricted: restricted, allowance: allowance, window: window, config: config, commands: [], allowAllAppsUntil: allowAllUntil)
    }

    private func evaluate(_ appId: String, _ state: DeviceState) -> AppDecision {
        let ledger = UsageLedger(date: state.allowance.date).synced(with: state.allowance)
        let decision = PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, now: now))
        return MacPolicy.evaluate(appId: appId, state: state, decision: decision, now: now)
    }

    private func deviceBlock(_ state: DeviceState) -> MacBlockReason? {
        let ledger = UsageLedger(date: state.allowance.date).synced(with: state.allowance)
        return MacPolicy.deviceBlock(state: state, decision: PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, now: now)))
    }

    func testExemptAndOwnAppsNeverCount() {
        let blocked = state(remaining: 0)
        XCTAssertEqual(evaluate("com.apple.finder", blocked), .allow(countsUsage: false))
        XCTAssertEqual(evaluate(MacPolicy.ownBundle, blocked), .allow(countsUsage: false))
    }

    func testAllowedAppCountsUntilTimeIsUp() {
        XCTAssertEqual(evaluate("com.apple.Safari", state()), .allow(countsUsage: true))
        XCTAssertEqual(evaluate("com.apple.Safari", state(remaining: 0)), .block(.core(.timeUp)))
    }

    func testAllowAlwaysSkipsTheAllowanceButNotTheWindow() {
        let apps = [AppPolicyEntry(appId: "com.apple.iWork.Pages", policy: .allowAlways)]
        XCTAssertEqual(evaluate("com.apple.iWork.Pages", state(apps: apps, remaining: 0)), .allow(countsUsage: false))
        let night = TimeWindow(start: ClockTime(hour: 7, minute: 0), end: ClockTime(hour: 9, minute: 0))
        XCTAssertEqual(evaluate("com.apple.iWork.Pages", state(apps: apps, window: night)), .block(.core(.outsideAllowedHours)))
        XCTAssertEqual(deviceBlock(state(window: night)), .core(.outsideAllowedHours))
    }

    func testManualBlockBlocksEverythingUntilItLifts() {
        let apps = [AppPolicyEntry(appId: "com.apple.iWork.Pages", policy: .allowAlways)]
        var blocked = state(apps: apps)
        blocked.forceBlocked = true
        blocked.forceBlockedUntil = now.addingTimeInterval(600)
        XCTAssertEqual(deviceBlock(blocked), .core(.manualBlock))
        XCTAssertEqual(evaluate("com.apple.iWork.Pages", blocked), .block(.core(.manualBlock)))
        blocked.forceBlockedUntil = now
        XCTAssertNil(deviceBlock(blocked))
        XCTAssertEqual(evaluate("com.apple.iWork.Pages", blocked), .allow(countsUsage: false))
        var paused = state(protectionActive: false)
        paused.forceBlocked = true
        XCTAssertNil(deviceBlock(paused))
    }

    func testBlockedAppsAndSystemBlocks() {
        let apps = [AppPolicyEntry(appId: "com.valvesoftware.steam", policy: .block)]
        XCTAssertEqual(evaluate("com.valvesoftware.steam", state(apps: apps)), .block(.core(.blockedByParents)))
        let system = SystemConfig(settingsBlocked: true, storeBlocked: true)
        XCTAssertEqual(evaluate("com.apple.systempreferences", state(system: system)), .block(.settingsBlocked))
        XCTAssertEqual(evaluate("com.apple.systempreferences", state(system: system, allowAllUntil: now.addingTimeInterval(600))), .block(.settingsBlocked))
        XCTAssertEqual(evaluate("com.apple.AppStore", state(system: system)), .block(.core(.storeBlocked)))
        XCTAssertEqual(evaluate("com.apple.AppStore", state(system: system, allowAllUntil: now.addingTimeInterval(600))), .allow(countsUsage: true))
    }

    func testSchedules() {
        let noon = TimeWindow(start: ClockTime(hour: 11, minute: 0), end: ClockTime(hour: 13, minute: 0))
        let homework = Schedule(id: "s", name: "Homework", days: Weekday.allCases, start: noon.start, end: noon.end, action: .allowOnly, apps: ["com.apple.iWork.Pages"])
        XCTAssertEqual(evaluate("com.apple.Safari", state(schedules: [homework])), .block(.core(.schedule(name: "Homework"))))
        XCTAssertEqual(evaluate("com.apple.iWork.Pages", state(schedules: [homework])), .allow(countsUsage: true))
        let bedtime = Schedule(id: "b", name: "Lunch", days: Weekday.allCases, start: noon.start, end: noon.end, action: .blockAll)
        XCTAssertEqual(deviceBlock(state(schedules: [bedtime])), .core(.schedule(name: "Lunch")))
    }

    func testNothingIsEnforcedWhilePausedOrUncovered() {
        XCTAssertEqual(evaluate("com.apple.Safari", state(remaining: 0, protectionActive: false)), .allow(countsUsage: true))
        XCTAssertEqual(evaluate("com.apple.Safari", state(remaining: 0, restricted: false)), .allow(countsUsage: true))
        XCTAssertNil(deviceBlock(state(window: TimeWindow(start: ClockTime(hour: 7, minute: 0), end: ClockTime(hour: 9, minute: 0)), protectionActive: false)))
    }

    func testQuitRequiresUnpairedOrPausedProtection() {
        XCTAssertTrue(MacLifecycle.canQuit(isPaired: false, server: nil, local: nil, now: now))
        XCTAssertFalse(MacLifecycle.canQuit(isPaired: true, server: nil, local: nil, now: now))
        XCTAssertFalse(MacLifecycle.canQuit(isPaired: true, server: state(restricted: false).protection, local: nil, now: now))
        XCTAssertTrue(MacLifecycle.canQuit(isPaired: true, server: state(protectionActive: false).protection, local: nil, now: now))
    }

    func testQuitUsesCurrentPauseDeadlineAndLocalOverride() {
        let deadline = now.addingTimeInterval(60)
        let server = ProtectionState(active: false, reactivateAt: deadline)
        XCTAssertTrue(MacLifecycle.canQuit(isPaired: true, server: server, local: nil, now: now))
        XCTAssertFalse(MacLifecycle.canQuit(isPaired: true, server: server, local: nil, now: deadline))

        let local = LocalProtectionOverride(method: "code", disabledAt: now, reactivateAt: deadline)
        XCTAssertTrue(MacLifecycle.canQuit(isPaired: true, server: ProtectionState(active: true), local: local, now: now))
        XCTAssertFalse(MacLifecycle.canQuit(isPaired: true, server: server, local: local, now: deadline))
    }

    func testGuardHonorsPersistedPausesAndResumesAtDeadline() throws {
        let deadline = now.addingTimeInterval(60)
        var preferences = [SharedStoreKey.deviceState.rawValue: try JSONCoding.encoder.encode(state())]
        XCTAssertFalse(try MacLifecycle.protectionPaused(preferences: preferences, now: now))
        preferences[SharedStoreKey.localProtection.rawValue] = try JSONCoding.encoder.encode(LocalProtectionOverride(method: "code", disabledAt: now, reactivateAt: deadline))
        XCTAssertTrue(try MacLifecycle.protectionPaused(preferences: preferences, now: now))
        XCTAssertFalse(try MacLifecycle.protectionPaused(preferences: preferences, now: deadline))

        var paused = state(protectionActive: false)
        paused.protection.reactivateAt = deadline
        preferences = [SharedStoreKey.deviceState.rawValue: try JSONCoding.encoder.encode(paused)]
        XCTAssertTrue(try MacLifecycle.protectionPaused(preferences: preferences, now: now))
        XCTAssertFalse(try MacLifecycle.protectionPaused(preferences: preferences, now: deadline))
    }

    func testGuardDoesNotTreatMissingOrCorruptStateAsPaused() throws {
        XCTAssertFalse(try MacLifecycle.protectionPaused(preferences: [:], now: now))
        XCTAssertThrowsError(try MacLifecycle.protectionPaused(preferences: [SharedStoreKey.deviceState.rawValue: Data("invalid".utf8)], now: now))
        let preferences = [
            SharedStoreKey.deviceState.rawValue: try JSONCoding.encoder.encode(state()),
            SharedStoreKey.localProtection.rawValue: Data("invalid".utf8)
        ]
        XCTAssertThrowsError(try MacLifecycle.protectionPaused(preferences: preferences, now: now))
    }
}
