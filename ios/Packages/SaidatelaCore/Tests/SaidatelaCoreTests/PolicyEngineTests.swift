import XCTest
@testable import SaidatelaCore

/// Enforcement precedence from docs/device-api.md.
final class PolicyEngineTests: XCTestCase {
    private func decide(_ state: DeviceState, at time: String, date: String = "2026-09-16", used: Int = 0, local: LocalProtectionOverride? = nil) -> PolicyDecision {
        let ledger = Fixtures.ledger(for: state, used: used)
        return PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, localProtection: local, now: Fixtures.berlin(date, time)))
    }

    func testAllowedInsideWindowShieldsOnlyBlockedAppsAndStore() throws {
        let state = try Fixtures.state()
        let decision = decide(state, at: "12:00")
        XCTAssertTrue(decision.protection.active)
        XCTAssertTrue(decision.insideWindow)
        XCTAssertEqual(decision.plan.categories, .none)
        XCTAssertEqual(decision.plan.applications, [.blocked])
        XCTAssertNil(decision.plan.reason)
        XCTAssertTrue(decision.plan.storeBlocked)
        XCTAssertTrue(decision.plan.tamperProtection)
        XCTAssertEqual(decision.remainingSeconds, 4400)
        XCTAssertEqual(decision.secondsUntilWindowEnd, 9 * 3600)
        XCTAssertNil(decision.activeSchedule)
    }

    func testProtectionDisabledEnforcesNothing() throws {
        var state = try Fixtures.state()
        state.protection = ProtectionState(active: false, disabledBy: "code", reactivateAt: nil)
        let decision = decide(state, at: "23:00")
        XCTAssertFalse(decision.protection.active)
        XCTAssertEqual(decision.plan, .clear)
        XCTAssertFalse(decision.plan.storeBlocked)
        XCTAssertFalse(decision.plan.tamperProtection)
    }

    func testUncoveredDeviceEnforcesNothing() throws {
        var state = try Fixtures.state()
        state.restricted = false
        // Inside the window and with blocked selections configured, the plan still clears everything.
        let decision = decide(state, at: "12:00")
        XCTAssertTrue(decision.protection.active)
        XCTAssertEqual(decision.plan, .clear)
    }

    func testLocalCodePauseWinsOverServer() throws {
        let state = try Fixtures.state()
        let local = LocalProtectionOverride(method: "code", disabledAt: Fixtures.berlin("22:00"), reactivateAt: Fixtures.berlin("22:10"))
        XCTAssertEqual(decide(state, at: "22:05", local: local).plan, .clear)
        // After the timer, protection is back and outside the window everything is blocked.
        let after = decide(state, at: "22:11", local: local)
        XCTAssertTrue(after.protection.active)
        XCTAssertTrue(after.protection.expiredOverride)
        XCTAssertEqual(after.plan.categories, .all(except: []))
    }

    func testOutsideWindowBlocksEverythingIncludingAllowAlways() throws {
        let state = try Fixtures.state()
        let decision = decide(state, at: "22:00")
        XCTAssertFalse(decision.insideWindow)
        XCTAssertEqual(decision.plan.categories, .all(except: []))
        XCTAssertEqual(decision.plan.reason, .outsideAllowedHours)
        XCTAssertTrue(decision.plan.applications.isEmpty)
    }

    func testBlockAllScheduleBeatsAllowOnlyAndAllowAlways() throws {
        // Sunday 2026-09-20 20:30: "Night" block_all schedule is active and inside the Sunday window (09:00-21:00).
        var state = try Fixtures.state()
        state.allowance.date = LocalDate(string: "2026-09-20")!
        state.window = state.config.window(for: .sun)
        let decision = decide(state, at: "20:30", date: "2026-09-20")
        XCTAssertTrue(decision.insideWindow)
        XCTAssertEqual(decision.plan.categories, .all(except: []))
        XCTAssertEqual(decision.plan.reason, .schedule(name: "Night"))
        XCTAssertEqual(decision.activeSchedule?.id, "sch_2")
    }

    func testAllowOnlyScheduleExemptsItsAppsAndKeepsBlockedApps() throws {
        let state = try Fixtures.state()
        // Wednesday 16:00: "Homework" allow_only schedule.
        let decision = decide(state, at: "16:00")
        XCTAssertEqual(decision.plan.categories, .all(except: [.schedule(id: "sch_1")]))
        XCTAssertEqual(decision.plan.applications, [.blocked])
        XCTAssertEqual(decision.plan.reason, .schedule(name: "Homework"))
        XCTAssertEqual(decision.activeSchedule?.id, "sch_1")
    }

    func testWindowBeatsSchedules() throws {
        var state = try Fixtures.state()
        // Move the Homework schedule outside the window: window still wins.
        state.config.schedules[0].start = ClockTime(hour: 21, minute: 30)
        state.config.schedules[0].end = ClockTime(hour: 23, minute: 0)
        let decision = decide(state, at: "22:00")
        XCTAssertEqual(decision.plan.reason, .outsideAllowedHours)
        XCTAssertEqual(decision.plan.categories, .all(except: []))
    }

    func testAllowanceExhaustedExemptsAllowAlways() throws {
        var state = try Fixtures.state()
        state.allowance.usedSeconds = 7800
        state.allowance.remainingSeconds = 0
        let decision = decide(state, at: "12:00")
        XCTAssertTrue(decision.allowanceExhausted)
        XCTAssertEqual(decision.plan.categories, .all(except: [.allowAlways]))
        XCTAssertEqual(decision.plan.applications, [.blocked])
        XCTAssertEqual(decision.plan.reason, .timeUp)
    }

    func testLocalUsageExhaustsAllowanceBetweenSyncs() throws {
        let state = try Fixtures.state()
        // Server said 4400 s remain; the device then counted 4400 s locally.
        let ledger = Fixtures.ledger(for: state).adding(seconds: 4400)
        let decision = PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, now: Fixtures.berlin("12:00")))
        XCTAssertEqual(decision.remainingSeconds, 0)
        XCTAssertEqual(decision.plan.reason, .timeUp)
    }

    func testUnlimitedAllowanceNeverExhausts() throws {
        var state = try Fixtures.state()
        state.allowance.dailyLimitSeconds = nil
        state.allowance.remainingSeconds = nil
        let ledger = Fixtures.ledger(for: state).adding(seconds: 100_000)
        let decision = PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, now: Fixtures.berlin("12:00")))
        XCTAssertNil(decision.remainingSeconds)
        XCTAssertEqual(decision.plan.categories, .none)
    }

    func testMidnightRolloverUsesConfigAndResetsUsage() throws {
        let state = try Fixtures.state()
        // Ledger exhausted on the 16th, evaluated on the 17th at 09:00 (Thursday, 120 min, 08:00-21:00).
        let exhausted = Fixtures.ledger(for: state).adding(seconds: 4400)
        let decision = PolicyEngine.evaluate(PolicyInput(state: state, usage: exhausted, now: Fixtures.berlin("2026-09-17", "09:00")))
        XCTAssertEqual(decision.date.description, "2026-09-17")
        XCTAssertEqual(decision.usage.usedSeconds, 0)
        XCTAssertEqual(decision.remainingSeconds, 120 * 60)
        XCTAssertFalse(decision.rules.fromServer)
        XCTAssertEqual(decision.plan.categories, .none)

        // Same day at 07:00 is before the Thursday window.
        let early = PolicyEngine.evaluate(PolicyInput(state: state, usage: exhausted, now: Fixtures.berlin("2026-09-17", "07:00")))
        XCTAssertEqual(early.plan.reason, .outsideAllowedHours)
    }

    func testAllowAllAppsLiftsExplicitBlocksAndStoreButNotTheWindow() throws {
        var state = try Fixtures.state()
        state.allowAllAppsUntil = Fixtures.berlin("2026-09-17", "06:00")
        let open = decide(state, at: "12:00")
        XCTAssertEqual(open.plan.categories, .none)
        XCTAssertTrue(open.plan.applications.isEmpty)
        XCTAssertFalse(open.plan.storeBlocked)
        XCTAssertNil(open.activeSchedule)

        let closed = decide(state, at: "22:00")
        XCTAssertEqual(closed.plan.reason, .outsideAllowedHours)
    }

    func testAllowAllAppsIgnoresABlockAllSchedule() throws {
        var state = try Fixtures.state()
        state.allowance.date = LocalDate(string: "2026-09-20")!
        state.window = state.config.window(for: .sun)
        state.allowAllAppsUntil = Fixtures.berlin("2026-09-20", "21:00")
        let decision = decide(state, at: "20:30", date: "2026-09-20")
        XCTAssertNil(decision.activeSchedule)
        XCTAssertEqual(decision.plan.categories, .none)
    }

    func testAllowAllAppsRestoresCachedRulesAfterTheDeadline() throws {
        var state = try Fixtures.state()
        state.allowance.date = LocalDate(string: "2026-09-20")!
        state.window = state.config.window(for: .sun)
        state.allowAllAppsUntil = Fixtures.berlin("2026-09-20", "11:00")

        let open = decide(state, at: "10:30", date: "2026-09-20")
        XCTAssertTrue(open.plan.applications.isEmpty)
        XCTAssertFalse(open.plan.storeBlocked)
        XCTAssertNil(open.activeSchedule)

        let restored = decide(state, at: "12:00", date: "2026-09-20")
        XCTAssertEqual(restored.plan.applications, [.blocked])
        XCTAssertTrue(restored.plan.storeBlocked)
        XCTAssertNil(restored.activeSchedule)

        let night = decide(state, at: "20:30", date: "2026-09-20")
        XCTAssertEqual(night.activeSchedule?.name, "Night")
        XCTAssertEqual(night.plan.reason, .schedule(name: "Night"))
        XCTAssertEqual(night.plan.categories, .all(except: []))
    }

    func testStoreBlockFollowsConfig() throws {
        var state = try Fixtures.state()
        state.config.system.storeBlocked = false
        XCTAssertFalse(decide(state, at: "12:00").plan.storeBlocked)
    }

    // MARK: - Planners

    func testActivityPlannerThresholdsAreAbsoluteUsage() throws {
        let state = try Fixtures.state()
        let decision = decide(state, at: "12:00", used: 1000)
        let plan = ActivityPlanner.plan(for: decision)
        XCTAssertEqual(plan.thresholds.map { $0.name }, [ActivityNames.warn15Event, ActivityNames.warn5Event, ActivityNames.limitEvent])
        XCTAssertEqual(plan.thresholds.map { $0.seconds }, [1000 + 4400 - 900, 1000 + 4400 - 300, 1000 + 4400])
        XCTAssertEqual(plan.window, state.window)
        XCTAssertEqual(ActivityPlanner.usage(forEvent: ActivityNames.limitEvent, in: plan), 5400)

        // With 4 minutes left only the limit threshold remains.
        var short = state
        short.allowance.remainingSeconds = 240
        let shortPlan = ActivityPlanner.plan(for: decide(short, at: "12:00", used: 1000))
        XCTAssertEqual(shortPlan.thresholds.map { $0.name }, [ActivityNames.limitEvent])

        // Exhausted or disabled: no thresholds.
        var exhausted = state
        exhausted.allowance.remainingSeconds = 0
        XCTAssertTrue(ActivityPlanner.plan(for: decide(exhausted, at: "12:00")).thresholds.isEmpty)
    }

    func testNotificationPlannerAllowanceAlertsFireOncePerDay() throws {
        var state = try Fixtures.state()
        state.allowance.remainingSeconds = 15 * 60
        let flags = NotificationFlags(date: state.allowance.date)
        let first = NotificationPlanner.allowanceAlerts(decision: decide(state, at: "12:00"), flags: flags)
        XCTAssertEqual(first.fire, [.allowanceBelow15])
        XCTAssertTrue(first.flags.allowanceBelow15)

        let again = NotificationPlanner.allowanceAlerts(decision: decide(state, at: "12:01"), flags: first.flags)
        XCTAssertTrue(again.fire.isEmpty)

        state.allowance.remainingSeconds = 5 * 60
        let five = NotificationPlanner.allowanceAlerts(decision: decide(state, at: "12:02"), flags: again.flags)
        XCTAssertEqual(five.fire, [.allowanceBelow5])

        // Next day the flags reset.
        let nextDay = NotificationPlanner.allowanceAlerts(decision: decide(state, at: "12:00", date: "2026-09-17"), flags: five.flags)
        XCTAssertEqual(nextDay.flags.date.description, "2026-09-17")
        XCTAssertFalse(nextDay.flags.allowanceBelow15)
    }

    func testNotificationPlannerWindowAlertsAreScheduledBeforeWindowEnd() throws {
        let state = try Fixtures.state()
        let now = Fixtures.berlin("12:00")
        let alerts = NotificationPlanner.windowAlerts(decision: decide(state, at: "12:00"), clock: Fixtures.clock, now: now)
        XCTAssertEqual(alerts.map { $0.kind }, [.windowEndsIn15, .windowEndsIn5])
        XCTAssertEqual(alerts[0].fireAt, Fixtures.berlin("20:45"))
        XCTAssertEqual(alerts[1].fireAt, Fixtures.berlin("20:55"))

        // At 20:50 only the 5 minute alert is still in the future.
        let late = NotificationPlanner.windowAlerts(decision: decide(state, at: "20:50"), clock: Fixtures.clock, now: Fixtures.berlin("20:50"))
        XCTAssertEqual(late.map { $0.kind }, [.windowEndsIn5])

        // Unrestricted day: nothing to schedule.
        var unrestricted = state
        unrestricted.window = nil
        XCTAssertTrue(NotificationPlanner.windowAlerts(decision: decide(unrestricted, at: "12:00"), clock: Fixtures.clock, now: now).isEmpty)
    }
}
