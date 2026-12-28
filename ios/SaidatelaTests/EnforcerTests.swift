import SaidatelaCore
import XCTest
@testable import Saidatela

/// What the Screen Time extensions run when iOS calls them. The callbacks themselves need a real iPhone.
final class EnforcerTests: XCTestCase {
    private let container = SharedContainer()
    private var savedState: DeviceState?
    private var savedLedger: UsageLedger?
    private var savedThresholds: [UsageThreshold]?

    override func setUp() {
        savedState = container.store.deviceState
        savedLedger = container.store.usageLedger
        savedThresholds = container.store.monitoringThresholds
    }

    override func tearDown() {
        container.store.deviceState = savedState
        container.store.usageLedger = savedLedger
        container.store.monitoringThresholds = savedThresholds
    }

    /// Thresholds only count other apps, so the time spent in Saidatela itself is added on top.
    func testReachedThresholdRaisesTheUsedTimeAndReportsIt() throws {
        let day = try XCTUnwrap(LocalDate(string: "2026-09-16"))
        let now = try XCTUnwrap(FamilyClock(identifier: "Europe/Berlin").date(on: day, at: ClockTime(hour: 14, minute: 0)))
        container.store.deviceState = makeState(day: day)
        container.store.usageLedger = UsageLedger(date: day, usedSeconds: 600, foregroundSeconds: 600)
        container.store.monitoringThresholds = [UsageThreshold(name: ActivityNames.limitEvent, seconds: 1800)]
        let enforcer = Enforcer(container: container)
        var reports = 0
        enforcer.onUsageCrossed = { reports += 1 }

        enforcer.recordThreshold(eventName: ActivityNames.limitEvent, now: now)

        XCTAssertEqual(container.store.usageLedger?.usedSeconds, 2400)
        XCTAssertEqual(container.store.usageLedger?.countedSeconds, 1800)
        XCTAssertEqual(reports, 1)
    }

    func testShieldGivesTheReasonOfTheCachedState() throws {
        let day = try XCTUnwrap(LocalDate(string: "2026-09-16"))
        container.store.deviceState = makeState(day: day, forceBlocked: true)
        XCTAssertEqual(container.blockReason(forApplication: nil), .manualBlock)

        container.store.deviceState = nil
        XCTAssertEqual(container.blockReason(forApplication: nil), .blockedByParents)
    }

    private func makeState(day: LocalDate, forceBlocked: Bool = false) -> DeviceState {
        return DeviceState(
            revision: "1",
            serverTime: Date(),
            timezone: "Europe/Berlin",
            device: DeviceInfo(id: "device", name: "iPhone", platform: "ios", childId: "child", childName: "Lucas"),
            protection: ProtectionState(active: true),
            allowance: Allowance(date: day, dailyLimitSeconds: nil, extraSeconds: 0, usedSeconds: 0, remainingSeconds: nil, holiday: false),
            window: nil,
            config: DeviceConfig(),
            commands: [],
            forceBlocked: forceBlocked
        )
    }
}
