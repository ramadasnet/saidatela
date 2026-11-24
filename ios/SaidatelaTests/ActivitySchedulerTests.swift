import SaidatelaCore
import XCTest
@testable import Saidatela

final class ActivitySchedulerTests: XCTestCase {
    func testRechecksWhenAllowAllExpiresInsideALocationWindow() throws {
        let clock = FamilyClock(identifier: "Europe/Berlin")
        let day = try XCTUnwrap(LocalDate(string: "2026-09-16"))
        let before = try XCTUnwrap(clock.date(on: day, at: ClockTime(hour: 14, minute: 0)))
        let during = try XCTUnwrap(clock.date(on: day, at: ClockTime(hour: 15, minute: 30))).addingTimeInterval(0.25)
        let end = try XCTUnwrap(clock.date(on: day, at: ClockTime(hour: 16, minute: 0)))
        let rule = LocationSchedule(id: "geo_1", name: "Guitar", days: [.wed], start: ClockTime(hour: 15, minute: 0), end: ClockTime(hour: 16, minute: 0), latitude: 52.5, longitude: 13.4, radiusMeters: 250)

        XCTAssertEqual(ActivityScheduler.locationOverrideExpiry(during, rules: [rule], now: before, clock: clock), during.addingTimeInterval(0.75))
        XCTAssertNil(ActivityScheduler.locationOverrideExpiry(end, rules: [rule], now: before, clock: clock))
        XCTAssertNil(ActivityScheduler.locationOverrideExpiry(during, rules: [rule], now: during, clock: clock))
    }
}
