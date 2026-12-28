import XCTest

/// Cold launch, background and pairing links (`saidatela://pair?code=…&api=…`) of an app that is not paired yet.
/// Nothing here pairs the device, so no test needs a server or an account.
@MainActor
final class LifecycleTests: XCTestCase {
    /// Not the placeholder of the field, which is also reported as the value of an empty field.
    private let code = "MNPQRSTUVW"
    private let app = XCUIApplication()

    override func setUp() async throws {
        continueAfterFailure = false
    }

    // MARK: - Tests

    func testColdLaunchShowsPairing() {
        app.launch()
        XCTAssertTrue(app.staticTexts["Saidatela"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.textFields.firstMatch.exists)
        XCTAssertTrue(app.buttons["Scan QR code"].exists)
        XCTAssertFalse(app.buttons["Pair device"].isEnabled, "Pairing needs a complete code")
    }

    /// A typed code is still there afterwards, so the app was resumed and not started again.
    func testBackgroundAndBackKeepsTheTypedCode() {
        app.launch()
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 30))
        field.tap()
        field.typeText(code)
        assertCodeIsFilledIn()

        goToHomeScreen()
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30))
        assertCodeIsFilledIn()
    }

    func testPairingLinkStartsTheApp() throws {
        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 30))
        try openPairingLink()
        assertPairingLinkIsFilledIn()
    }

    func testPairingLinkResumesTheAppFromTheBackground() throws {
        app.launch()
        XCTAssertTrue(app.textFields.firstMatch.waitForExistence(timeout: 30))
        goToHomeScreen()
        try openPairingLink()
        assertPairingLinkIsFilledIn()
    }

    // MARK: - Helpers

    private func goToHomeScreen() {
        XCUIDevice.shared.press(.home)
        let background = [XCUIApplication.State.runningBackground, .runningBackgroundSuspended].map(\.rawValue)
        wait(for: [expectation(for: NSPredicate(format: "state IN %@", background), evaluatedWith: app)], timeout: 30)
    }

    /// Opens the link through the system, like a scanned QR code, so the registered URL scheme is covered too.
    private func openPairingLink() throws {
        XCUIDevice.shared.system.open(try XCTUnwrap(URL(string: "saidatela://pair?code=\(code)&api=https://pair.example.com")))
        // iOS can ask first whether to open the link in Saidatela.
        if !app.wait(for: .runningForeground, timeout: 10) {
            let confirm = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Open"]
            if confirm.waitForExistence(timeout: 10) { confirm.tap() }
        }
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30))
    }

    /// The code and the server both come from the link (Debug builds show the server).
    private func assertPairingLinkIsFilledIn() {
        assertCodeIsFilledIn()
        XCTAssertTrue(app.staticTexts["Server: pair.example.com"].waitForExistence(timeout: 10))
    }

    private func assertCodeIsFilledIn() {
        let field = app.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 30))
        wait(for: [expectation(for: NSPredicate(format: "value == %@", code), evaluatedWith: field)], timeout: 30)
        XCTAssertTrue(app.buttons["Pair device"].isEnabled)
    }
}
