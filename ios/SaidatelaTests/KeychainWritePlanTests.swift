import Security
import XCTest
@testable import Saidatela

/// A failed keychain update must keep the item that is already stored. Deleting it and then failing
/// to insert the replacement would drop the parent PIN or the device token.
final class KeychainWritePlanTests: XCTestCase {
    func testFailedUpdateKeepsTheExistingItem() {
        XCTAssertEqual(KeychainStore.writePlan(for: errSecSuccess), .updated)
        XCTAssertEqual(KeychainStore.writePlan(for: errSecItemNotFound), .insert)
        XCTAssertEqual(KeychainStore.writePlan(for: errSecAuthFailed), .keepExisting)
    }
}
