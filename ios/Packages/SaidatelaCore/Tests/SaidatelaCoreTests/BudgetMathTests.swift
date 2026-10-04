import XCTest
@testable import SaidatelaCore

/// Budget math: thresholds live in the DeviceActivity "counted" domain, the ledger keeps the two usage
/// domains apart, and already-reached thresholds never make time-up depend on undocumented behaviour.
final class BudgetMathTests: XCTestCase {
    func testThresholdsAreComputedInCountedUsageDomain() throws {
        let state = try Fixtures.state()
        // 400 s of the 1000 s used were spent in the Saidatela app itself: DeviceActivity only counted 600 s,
        // so the thresholds must be based on 600 s, not on the mixed total.
        let ledger = UsageLedger(date: state.allowance.date, usedSeconds: 1000, foregroundSeconds: 400).synced(with: state.allowance)
        let decision = PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, now: Fixtures.berlin("12:00")))
        let plan = ActivityPlanner.plan(for: decision)

        XCTAssertEqual(decision.usage.countedSeconds, 600)
        XCTAssertEqual(plan.thresholds.map { $0.name }, [ActivityNames.warn15Event, ActivityNames.warn5Event, ActivityNames.limitEvent])
        XCTAssertEqual(plan.thresholds.map { $0.seconds }, [600 + 4400 - 900, 600 + 4400 - 300, 600 + 4400])
    }

    func testAlreadyReachedWarningsAreDroppedButTimeUpAlwaysFires() throws {
        // 10 minutes left: the 15 minute warning is in the past, the 5 minute one and the limit are not.
        var short = try Fixtures.state()
        short.allowance.remainingSeconds = 600
        let decision = PolicyEngine.evaluate(PolicyInput(state: short, usage: Fixtures.ledger(for: short), now: Fixtures.berlin("12:00")))
        let plan = ActivityPlanner.plan(for: decision)
        XCTAssertEqual(plan.thresholds.map { $0.name }, [ActivityNames.warn5Event, ActivityNames.limitEvent])

        // The passed warning is applied immediately by the notification planner instead of a DeviceActivity
        // event, so nothing depends on already-exceeded thresholds firing (undocumented behaviour).
        let alerts = NotificationPlanner.allowanceAlerts(decision: decision, flags: NotificationFlags(date: decision.date))
        XCTAssertEqual(alerts.fire, [.allowanceBelow15])

        // Less than a minute of counted usage left: the limit is clamped to the minimum so time-up still
        // fires (at most a minute late) instead of never.
        var tiny = try Fixtures.state()
        tiny.allowance.remainingSeconds = 30
        let tinyPlan = ActivityPlanner.plan(for: PolicyEngine.evaluate(PolicyInput(state: tiny, usage: Fixtures.ledger(for: tiny), now: Fixtures.berlin("12:00"))))
        XCTAssertEqual(tinyPlan.thresholds.map { $0.name }, [ActivityNames.limitEvent])
        XCTAssertEqual(tinyPlan.thresholds.map { $0.seconds }, [ActivityPlanner.minimumThresholdSeconds])
    }

    func testUsageLedgerSplitsCountedUsageFromOwnForegroundTime() {
        var ledger = UsageLedger(date: LocalDate(string: "2026-09-16")!)
        ledger = ledger.adding(seconds: 300)
        XCTAssertEqual(ledger.usedSeconds, 300)
        XCTAssertEqual(ledger.foregroundSeconds, 300)
        XCTAssertEqual(ledger.countedSeconds, 0, "the app's own foreground time is invisible to DeviceActivity")

        // A threshold at 1000 s of counted usage means at least 1300 s used in total.
        let raised = ledger.raised(toAtLeast: 1000 + ledger.foregroundSeconds)
        XCTAssertEqual(raised.countedSeconds, 1000)
        XCTAssertEqual(raised.usedSeconds, 1300)
    }

    func testUsageLedgerRecordsFromBeforeTheDomainSplitDecodeAsCountedUsage() throws {
        let json = """
        {"date": "2026-09-16", "usedSeconds": 1200, "usedSecondsAtSync": 0, "hasServerValue": false}
        """
        let ledger = try JSONCoding.decoder.decode(UsageLedger.self, from: Data(json.utf8))
        XCTAssertEqual(ledger.usedSeconds, 1200)
        XCTAssertEqual(ledger.foregroundSeconds, 0)
        XCTAssertEqual(ledger.countedSeconds, 1200, "pre-split records keep their threshold meaning")
    }

    func testWindowAlertsAcrossMidnight() throws {
        // An overnight window (22:00 - 02:00) that started today ends tomorrow morning.
        var state = try Fixtures.state()
        state.window = TimeWindow(start: ClockTime(hour: 22, minute: 0), end: ClockTime(hour: 2, minute: 0))
        let now = Fixtures.berlin("2026-09-16", "23:00")
        let evening = PolicyEngine.evaluate(PolicyInput(state: state, usage: Fixtures.ledger(for: state), now: now))
        let alerts = NotificationPlanner.windowAlerts(decision: evening, clock: Fixtures.clock, now: now)
        XCTAssertEqual(alerts.map { $0.kind }, [.windowEndsIn15, .windowEndsIn5])
        XCTAssertEqual(alerts.map { $0.fireAt }, [Fixtures.berlin("2026-09-17", "01:45"), Fixtures.berlin("2026-09-17", "01:55")])

        // Inside the tail after midnight the window ends today, not tomorrow.
        var nextDay = state
        nextDay.allowance.date = LocalDate(string: "2026-09-17")!
        let earlyNow = Fixtures.berlin("2026-09-17", "01:00")
        let early = PolicyEngine.evaluate(PolicyInput(state: nextDay, usage: Fixtures.ledger(for: nextDay), now: earlyNow))
        let tail = NotificationPlanner.windowAlerts(decision: early, clock: Fixtures.clock, now: earlyNow)
        XCTAssertEqual(tail.map { $0.fireAt }, [Fixtures.berlin("2026-09-17", "01:45"), Fixtures.berlin("2026-09-17", "01:55")])
    }

    func testWarningsFireOncePerFamilyDay() {
        let date = LocalDate(string: "2026-09-16")!
        let first = NotificationPlanner.shouldFire(.allowanceBelow5, date: date, flags: NotificationFlags(date: date))
        XCTAssertTrue(first.fire)
        XCTAssertTrue(first.flags.allowanceBelow15, "the 5 minute warning also covers the 15 minute one")
        XCTAssertFalse(NotificationPlanner.shouldFire(.allowanceBelow5, date: date, flags: first.flags).fire)

        let nextDay = NotificationPlanner.shouldFire(.allowanceBelow5, date: LocalDate(string: "2026-09-17")!, flags: first.flags)
        XCTAssertTrue(nextDay.fire, "the flags roll over with the family day")
    }
}
