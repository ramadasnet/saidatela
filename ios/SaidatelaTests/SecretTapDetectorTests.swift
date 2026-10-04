import XCTest
@testable import Saidatela

/// The secret parent gesture on the blocked screen: 5 taps on the title within 2 seconds reveal the
/// offline PIN / online code unlock form (REQUIREMENTS.md "When an app is blocked...").
final class SecretTapDetectorTests: XCTestCase {
    func testFiveQuickTapsRevealTheUnlockForm() {
        var detector = SecretTapDetector()
        let start = Date()
        for i in 0..<4 {
            XCTAssertFalse(detector.register(at: start.addingTimeInterval(Double(i) * 0.3)), "not complete before the fifth tap")
        }
        XCTAssertTrue(detector.register(at: start.addingTimeInterval(1.3)))
    }

    func testSlowTapsNeverRevealTheUnlockForm() {
        var detector = SecretTapDetector()
        let start = Date()
        for i in 0..<6 {
            XCTAssertFalse(detector.register(at: start.addingTimeInterval(Double(i) * 0.6)), "taps outside the window must not accumulate")
        }
    }

    func testSequenceResetsAfterCompletion() {
        var detector = SecretTapDetector()
        let start = Date()
        for i in 0..<5 {
            _ = detector.register(at: start.addingTimeInterval(Double(i) * 0.3))
        }
        // The counter restarts after a completed gesture.
        for i in 5..<8 {
            XCTAssertFalse(detector.register(at: start.addingTimeInterval(Double(i) * 0.3)))
        }
    }
}
