import XCTest
@testable import SaidatelaCore

/// Guardian code (TOTP) verification, test vectors from docs/device-api.md "Guardian codes".
final class GuardianCodeTests: XCTestCase {
    private let secret = "MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTI"

    private func settings(period: Int = 60, tolerance: Int = 3) -> GuardianCodeSettings {
        return GuardianCodeSettings(secret: secret, digits: 8, periodSeconds: period, toleranceSteps: tolerance)
    }

    private func code(at seconds: TimeInterval, period: Int = 60) -> String {
        let key = GuardianCode.decodeBase64URL(secret)!
        return GuardianCode.code(key: key, counter: GuardianCode.counter(at: Date(timeIntervalSince1970: seconds), periodSeconds: period), digits: 8)
    }

    func testVectors() {
        XCTAssertEqual(code(at: 59, period: 30), "46119246")
        XCTAssertEqual(code(at: 1111111109, period: 30), "68084774")
        XCTAssertEqual(code(at: 2000000000, period: 30), "90698825")
        XCTAssertEqual(code(at: 59), "18920136")
        XCTAssertEqual(code(at: 1234567890), "16450756")
    }

    func testAcceptsCodeAndReturnsItsCounter() {
        let now = Date(timeIntervalSince1970: 1234567890)
        XCTAssertEqual(GuardianCode.verify("16450756", settings: settings(), at: now, lastAcceptedCounter: nil), 20576131)
        XCTAssertEqual(GuardianCode.verify(" 1645-0756 ", settings: settings(), at: now, lastAcceptedCounter: nil), 20576131, "spaces and dashes are ignored")
    }

    func testToleranceWindowEdges() {
        // The code of counter 20576131 stays valid for exactly `toleranceSteps` steps on either side.
        XCTAssertNotNil(GuardianCode.verify("16450756", settings: settings(), at: Date(timeIntervalSince1970: 1234567890 + 3 * 60), lastAcceptedCounter: nil))
        XCTAssertNil(GuardianCode.verify("16450756", settings: settings(), at: Date(timeIntervalSince1970: 1234567890 + 4 * 60), lastAcceptedCounter: nil))
        XCTAssertNotNil(GuardianCode.verify("16450756", settings: settings(), at: Date(timeIntervalSince1970: 1234567890 - 3 * 60), lastAcceptedCounter: nil))
        XCTAssertNil(GuardianCode.verify("16450756", settings: settings(), at: Date(timeIntervalSince1970: 1234567890 - 4 * 60), lastAcceptedCounter: nil))
        XCTAssertNil(GuardianCode.verify("16450756", settings: settings(tolerance: 0), at: Date(timeIntervalSince1970: 1234567890 + 60), lastAcceptedCounter: nil))
    }

    func testReplayIsRejected() {
        let now = Date(timeIntervalSince1970: 1234567890)
        XCTAssertNil(GuardianCode.verify("16450756", settings: settings(), at: now, lastAcceptedCounter: 20576131))
        XCTAssertNil(GuardianCode.verify("16450756", settings: settings(), at: now, lastAcceptedCounter: 20576132))
        XCTAssertEqual(GuardianCode.verify("16450756", settings: settings(), at: now, lastAcceptedCounter: 20576130), 20576131)
    }

    func testWrongOrMalformedCodesAreRejected() {
        let now = Date(timeIntervalSince1970: 1234567890)
        XCTAssertNil(GuardianCode.verify("16450757", settings: settings(), at: now, lastAcceptedCounter: nil))
        XCTAssertNil(GuardianCode.verify("1645075", settings: settings(), at: now, lastAcceptedCounter: nil))
        XCTAssertNil(GuardianCode.verify("16450756a", settings: settings(), at: now, lastAcceptedCounter: nil))
        XCTAssertNil(GuardianCode.verify("1645.0756", settings: settings(), at: now, lastAcceptedCounter: nil))
        XCTAssertNil(GuardianCode.verify("", settings: settings(), at: now, lastAcceptedCounter: nil))
    }
}
