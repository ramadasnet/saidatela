import XCTest
@testable import SaidatelaCore

final class LocationGuardTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_000_000)

    func testFirstFixIsAccepted() {
        XCTAssertTrue(AutoLocationGuard.shouldSend(now: now, previous: nil, latitude: 0, longitude: 0, accuracyMeters: 50))
    }

    func testIntervalAndMovementGuards() {
        let previous = AutoLocationFix(at: now, latitude: 0, longitude: 0, accuracyMeters: 20)
        XCTAssertFalse(AutoLocationGuard.shouldSend(now: now.addingTimeInterval(299), previous: previous, latitude: 1, longitude: 1, accuracyMeters: 20))
        XCTAssertFalse(AutoLocationGuard.shouldSend(now: now.addingTimeInterval(300), previous: previous, latitude: 0.0005, longitude: 0, accuracyMeters: 20))
        XCTAssertTrue(AutoLocationGuard.shouldSend(now: now.addingTimeInterval(300), previous: previous, latitude: 0.001, longitude: 0, accuracyMeters: 20))
    }

    func testCombinedAccuracyThreshold() {
        let previous = AutoLocationFix(at: now, latitude: 0, longitude: 0, accuracyMeters: 100)
        XCTAssertFalse(AutoLocationGuard.shouldSend(now: now.addingTimeInterval(300), previous: previous, latitude: 0.0015, longitude: 0, accuracyMeters: 100))
        XCTAssertTrue(AutoLocationGuard.shouldSend(now: now.addingTimeInterval(300), previous: previous, latitude: 0.0019, longitude: 0, accuracyMeters: 100))
    }
}
