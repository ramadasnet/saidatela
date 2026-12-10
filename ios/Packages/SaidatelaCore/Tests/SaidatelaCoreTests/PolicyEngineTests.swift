import XCTest
@testable import SaidatelaCore

/// Enforcement precedence from docs/device-api.md.
final class PolicyEngineTests: XCTestCase {
    func testLocationWindowFailsClosedWithoutUsableFixAndPreservesAllowance() throws {
        var state = try Fixtures.state()
        let rule = LocationSchedule(id: "geo", name: "Guitar", days: [.wed], start: ClockTime(hour: 12, minute: 0), end: ClockTime(hour: 13, minute: 0), latitude: 52.5, longitude: 13.4, radiusMeters: 150)
        state.config.locationSchedules = [rule]
        let now = Fixtures.berlin("12:30")
        let inside = LocationFix(latitude: 52.5, longitude: 13.4, accuracyMeters: 10, at: now)
        func plan(_ fix: LocationFix?, used: Int = 0) -> ShieldPlan {
            PolicyEngine.evaluate(PolicyInput(state: state, usage: Fixtures.ledger(for: state).adding(seconds: used), now: now, locationFix: fix)).plan
        }
        XCTAssertEqual(plan(nil).categories, .all(except: [.allowAlways]))
        XCTAssertEqual(plan(LocationFix(latitude: 52.5, longitude: 13.4, accuracyMeters: 100, at: now)).reason, .schedule(name: "Guitar"))
        XCTAssertEqual(plan(LocationFix(latitude: 52.5, longitude: 13.4, accuracyMeters: 10, at: now.addingTimeInterval(-60))).reason, .schedule(name: "Guitar"))
        XCTAssertEqual(plan(inside).categories, .none)
        XCTAssertEqual(plan(inside, used: 7200).reason, .timeUp)
        state.config.privacyMode = true
        XCTAssertEqual(plan(inside).reason, .schedule(name: "Guitar"))

        state.config.privacyMode = false
        state.config.schedules[0].start = rule.start
        XCTAssertEqual(plan(inside).categories, .all(except: [.schedule(id: "sch_1")]))
        XCTAssertEqual(plan(inside, used: 7200).categories, .allExceptIntersection([.schedule(id: "sch_1"), .allowAlways]))
        XCTAssertEqual(plan(nil).categories, .allExceptIntersection([.schedule(id: "sch_1"), .allowAlways]))
    }

    func testLocationWindowUsesTheStartingWeekdayAcrossMidnight() {
        let clock = FamilyClock(identifier: "Europe/Berlin")
        let rule = LocationSchedule(id: "geo", name: "Overnight", days: [.wed], start: ClockTime(hour: 23, minute: 50), end: ClockTime(hour: 0, minute: 10), latitude: 52.5, longitude: 13.4, radiusMeters: 150)
        let start = Fixtures.berlin("23:50")
        let end = start.addingTimeInterval(20 * 60)
        XCTAssertTrue(rule.isActive(at: start.addingTimeInterval(19 * 60), clock: clock))
        XCTAssertFalse(rule.isActive(at: end, clock: clock))
        XCTAssertEqual(rule.upcomingBoundaries(after: start, clock: clock).first, end)
        let leadIn = start.addingTimeInterval(-60)
        let beforeLeadIn = rule.trackingState(at: leadIn.addingTimeInterval(-1), clock: clock, leadIn: 60)
        XCTAssertFalse(beforeLeadIn.active)
        XCTAssertEqual(beforeLeadIn.nextCheck, leadIn)
        XCTAssertTrue(rule.trackingState(at: leadIn, clock: clock, leadIn: 60).active)
        let afterMidnight = rule.trackingState(at: end.addingTimeInterval(-1), clock: clock, leadIn: 60)
        XCTAssertTrue(afterMidnight.active)
        XCTAssertEqual(afterMidnight.nextCheck, end)
        XCTAssertFalse(rule.trackingState(at: end, clock: clock, leadIn: 60).active)
    }

    func testTrackingCalendarReusesDatesAndUpdatesForChangedInputs() {
        let clock = FamilyClock(identifier: "Europe/Berlin")
        var calendar = LocationSchedule.TrackingCalendar()
        let morning = LocationSchedule(id: "am", name: "Morning", days: [.wed], start: ClockTime(hour: 10, minute: 0), end: ClockTime(hour: 12, minute: 0), latitude: 52.5, longitude: 13.4, radiusMeters: 150)
        let noon = LocationSchedule(id: "pm", name: "Noon", days: [.wed, .thu], start: ClockTime(hour: 12, minute: 30), end: ClockTime(hour: 14, minute: 0), latitude: 52.5, longitude: 13.4, radiusMeters: 150)

        let initial = calendar.state(for: [morning, noon], at: Fixtures.berlin("11:00"), clock: clock, leadIn: 60)
        XCTAssertTrue(initial.active)
        XCTAssertEqual(initial.nextCheck, Fixtures.berlin("12:00"))
        let gap = calendar.state(for: [morning, noon], at: Fixtures.berlin("12:00"), clock: clock, leadIn: 60)
        XCTAssertFalse(gap.active)
        XCTAssertEqual(gap.nextCheck, Fixtures.berlin("12:29"))
        XCTAssertTrue(calendar.state(for: [morning, noon], at: Fixtures.berlin("12:29"), clock: clock, leadIn: 60).active)
        XCTAssertTrue(calendar.state(for: [morning, noon], at: Fixtures.berlin("11:00"), clock: clock, leadIn: 60).active)
        XCTAssertFalse(calendar.state(for: [noon], at: Fixtures.berlin("11:00"), clock: clock, leadIn: 60).active)

        let thursday = Fixtures.berlin("2026-09-17", "13:00")
        XCTAssertTrue(calendar.state(for: [noon], at: thursday, clock: clock, leadIn: 60).active)
        let utc = FamilyClock(identifier: "UTC")
        let changedZone = calendar.state(for: [noon], at: thursday, clock: utc, leadIn: 60)
        XCTAssertFalse(changedZone.active)
        XCTAssertEqual(changedZone.nextCheck, Fixtures.berlin("2026-09-17", "14:29"))
    }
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

    func testManualBlockBlocksEverythingUntilItLiftsOffline() throws {
        var state = try Fixtures.state()
        state.forceBlocked = true
        state.forceBlockedUntil = Fixtures.berlin("14:00")
        let blocked = decide(state, at: "12:00")
        XCTAssertTrue(blocked.forceBlocked)
        XCTAssertEqual(blocked.plan.categories, .all(except: []))
        XCTAssertEqual(blocked.plan.reason, .manualBlock)
        XCTAssertTrue(blocked.plan.applications.isEmpty)

        // At forceBlockedUntil the cached config applies again without a new state.
        let lifted = decide(state, at: "14:00")
        XCTAssertFalse(lifted.forceBlocked)
        XCTAssertEqual(lifted.plan.categories, .none)
        XCTAssertEqual(lifted.plan.applications, [.blocked])

        // Without an end the block stays until the guardians lift it, and a pause still wins.
        state.forceBlockedUntil = nil
        XCTAssertEqual(decide(state, at: "18:00").plan.reason, .manualBlock)
        state.protection = ProtectionState(active: false, disabledBy: "code", reactivateAt: nil)
        XCTAssertEqual(decide(state, at: "18:00").plan, .clear)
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
