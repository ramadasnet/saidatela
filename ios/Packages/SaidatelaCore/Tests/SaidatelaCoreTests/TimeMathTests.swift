import XCTest
@testable import SaidatelaCore

/// Family timezone day / window / schedule math.
final class TimeMathTests: XCTestCase {
    func testLocalDateAndWeekdayUseFamilyTimezone() {
        // 2026-09-16 23:30 Berlin is 21:30 UTC the same day, 2026-09-17 00:30 Berlin is 22:30 UTC on the 16th.
        let lateEvening = Fixtures.berlin("2026-09-16", "23:30")
        XCTAssertEqual(Fixtures.clock.localDate(lateEvening).description, "2026-09-16")
        XCTAssertEqual(Fixtures.clock.weekday(lateEvening), .wed)

        let afterMidnight = Fixtures.berlin("2026-09-17", "00:30")
        XCTAssertEqual(Fixtures.clock.localDate(afterMidnight).description, "2026-09-17")
        XCTAssertEqual(Fixtures.clock.weekday(afterMidnight), .thu)
        XCTAssertEqual(Fixtures.clock.secondsSinceMidnight(afterMidnight), 30 * 60)

        // The same instant seen from UTC is still the 16th: the family clock must win.
        let utc = FamilyClock(identifier: "UTC")
        XCTAssertEqual(utc.localDate(afterMidnight).description, "2026-09-16")
    }

    func testWindowContainmentAndRemaining() {
        let window = TimeWindow(start: ClockTime(hour: 8, minute: 0), end: ClockTime(hour: 21, minute: 0))
        XCTAssertTrue(window.contains(secondsSinceMidnight: 8 * 3600))
        XCTAssertFalse(window.contains(secondsSinceMidnight: 21 * 3600), "end is exclusive")
        XCTAssertFalse(window.contains(secondsSinceMidnight: 7 * 3600 + 3599))
        XCTAssertEqual(window.secondsUntilEnd(secondsSinceMidnight: 20 * 3600 + 50 * 60), 10 * 60)
        XCTAssertNil(window.secondsUntilEnd(secondsSinceMidnight: 22 * 3600))

        let overnight = TimeWindow(start: ClockTime(hour: 22, minute: 0), end: ClockTime(hour: 2, minute: 0))
        XCTAssertTrue(overnight.spansMidnight)
        XCTAssertTrue(overnight.contains(secondsSinceMidnight: 23 * 3600))
        XCTAssertTrue(overnight.contains(secondsSinceMidnight: 1 * 3600))
        XCTAssertFalse(overnight.contains(secondsSinceMidnight: 12 * 3600))
        XCTAssertEqual(overnight.secondsUntilEnd(secondsSinceMidnight: 23 * 3600), 3 * 3600)
    }

    func testClockTimeParsing() {
        XCTAssertNotNil(ClockTime(string: "08:00"))
        XCTAssertNotNil(ClockTime(string: "24:00"))
        XCTAssertNil(ClockTime(string: "24:01"))
        XCTAssertNil(ClockTime(string: "24:15"))
        XCTAssertNil(ClockTime(string: "25:00"))
        XCTAssertNil(ClockTime(string: "invalid"))
    }

    func testDayRulesUseServerValuesForTodayAndConfigForOtherDays() throws {
        let state = try Fixtures.state()
        let today = LocalDate(string: "2026-09-16")!
        let rules = DayRules.resolve(state: state, date: today, clock: Fixtures.clock)
        XCTAssertTrue(rules.fromServer)
        XCTAssertEqual(rules.dailyLimitSeconds, 7200)
        XCTAssertEqual(rules.extraSeconds, 600)
        XCTAssertEqual(rules.totalAllowanceSeconds, 7800)

        // Thursday 2026-09-17 comes from the config: 120 min, 08:00-21:00.
        let thursday = DayRules.resolve(state: state, date: LocalDate(string: "2026-09-17")!, clock: Fixtures.clock)
        XCTAssertFalse(thursday.fromServer)
        XCTAssertEqual(thursday.dailyLimitSeconds, 120 * 60)
        XCTAssertEqual(thursday.window?.start, ClockTime(hour: 8, minute: 0))

        // Tuesday has a null window: unrestricted.
        let tuesday = DayRules.resolve(state: state, date: LocalDate(string: "2026-09-22")!, clock: Fixtures.clock)
        XCTAssertNil(tuesday.window)
        XCTAssertTrue(tuesday.isInsideWindow(secondsSinceMidnight: 3 * 3600))

        // Holiday mode overrides the weekly config between the dates.
        let holiday = DayRules.resolve(state: state, date: LocalDate(string: "2026-12-25")!, clock: Fixtures.clock)
        XCTAssertTrue(holiday.holiday)
        XCTAssertEqual(holiday.dailyLimitSeconds, 300 * 60)
        XCTAssertEqual(holiday.window?.end, ClockTime(hour: 22, minute: 30))
        let afterHoliday = DayRules.resolve(state: state, date: LocalDate(string: "2027-01-07")!, clock: Fixtures.clock)
        XCTAssertFalse(afterHoliday.holiday)
    }

    func testScheduleActivation() throws {
        let state = try Fixtures.state()
        let homework = state.config.schedules[0]
        XCTAssertTrue(homework.isActive(weekday: .wed, secondsSinceMidnight: 16 * 3600))
        XCTAssertFalse(homework.isActive(weekday: .wed, secondsSinceMidnight: 17 * 3600), "end exclusive")
        XCTAssertFalse(homework.isActive(weekday: .sat, secondsSinceMidnight: 16 * 3600))
    }

    func testUsageLedgerRolloverAndEstimates() throws {
        let state = try Fixtures.state()
        var ledger = Fixtures.ledger(for: state, used: 1000)
        let rules = DayRules.resolve(state: state, date: state.allowance.date, clock: Fixtures.clock)

        // Nothing consumed since sync: the server value is the estimate.
        XCTAssertEqual(ledger.estimatedRemainingSeconds(rules: rules), 4400)

        // 10 minutes of local usage reduce the estimate.
        ledger = ledger.adding(seconds: 600)
        XCTAssertEqual(ledger.usedSeconds, 1600)
        XCTAssertEqual(ledger.estimatedRemainingSeconds(rules: rules), 3800)

        // Thresholds only raise the counter.
        ledger = ledger.raised(toAtLeast: 1500)
        XCTAssertEqual(ledger.usedSeconds, 1600)
        ledger = ledger.raised(toAtLeast: 2000)
        XCTAssertEqual(ledger.usedSeconds, 2000)

        // Rolling to the next family day resets everything and falls back to the config.
        let nextDay = LocalDate(string: "2026-09-17")!
        let rolled = ledger.rolled(to: nextDay)
        XCTAssertEqual(rolled.usedSeconds, 0)
        XCTAssertFalse(rolled.hasServerValue)
        let thursdayRules = DayRules.resolve(state: state, date: nextDay, clock: Fixtures.clock)
        XCTAssertEqual(rolled.adding(seconds: 60).estimatedRemainingSeconds(rules: thursdayRules), 120 * 60 - 60)

        // Unlimited days have no estimate.
        let unlimited = DayRules(date: nextDay, dailyLimitSeconds: nil, extraSeconds: 0, window: nil, holiday: false, fromServer: false)
        XCTAssertNil(rolled.estimatedRemainingSeconds(rules: unlimited))
    }

    func testProtectionResolver() {
        let now = Fixtures.berlin("12:00")
        let server = ProtectionState(active: true)

        XCTAssertTrue(ProtectionResolver.resolve(server: server, local: nil, now: now).active)

        let local = LocalProtectionOverride(method: "code", disabledAt: now, reactivateAt: now.addingTimeInterval(600))
        let paused = ProtectionResolver.resolve(server: server, local: local, now: now.addingTimeInterval(60))
        XCTAssertFalse(paused.active)
        XCTAssertEqual(paused.method, "code")

        let expired = ProtectionResolver.resolve(server: server, local: local, now: now.addingTimeInterval(601))
        XCTAssertTrue(expired.active)
        XCTAssertTrue(expired.expiredOverride)

        let serverPaused = ProtectionState(active: false, disabledBy: "code", reactivateAt: now.addingTimeInterval(3600))
        XCTAssertFalse(ProtectionResolver.resolve(server: serverPaused, local: nil, now: now).active)
        XCTAssertTrue(ProtectionResolver.resolve(server: serverPaused, local: nil, now: now.addingTimeInterval(3601)).active)

        let serverPausedForever = ProtectionState(active: false, disabledBy: "code", reactivateAt: nil)
        XCTAssertFalse(ProtectionResolver.resolve(server: serverPausedForever, local: nil, now: now.addingTimeInterval(86400 * 7)).active)
    }
}
