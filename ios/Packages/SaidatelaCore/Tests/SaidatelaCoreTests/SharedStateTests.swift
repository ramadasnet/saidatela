import XCTest
@testable import SaidatelaCore

/// Storage behavior that keeps the device consistent: stable event ids for idempotent queue flushing,
/// cross-process safe offline queues, once-per-command notifications and 429 backoff.
final class SharedStateTests: XCTestCase {
    func testEventIdsSurviveQueueEncoding() throws {
        let event = DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: "Home"))
        let data = try JSONCoding.encoder.encode([event])
        let decoded = try JSONCoding.decoder.decode([DeviceEvent].self, from: data)
        XCTAssertEqual(decoded.count, 1)
        XCTAssertEqual(decoded.first?.id, event.id, "the offline queue must keep stable identities")
        XCTAssertEqual(decoded.first?.type, event.type)
        XCTAssertEqual(decoded.first?.data, event.data)
        XCTAssertEqual(decoded.first?.at.timeIntervalSince(event.at).magnitude ?? 1, 0, accuracy: 0.001, "timestamps keep their millisecond precision")
    }

    func testEventsRequestNeverLeaksLocalIds() throws {
        let event = DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: "Home"))
        let encoded = try JSONCoding.encoder.encode(EventsRequest(events: [event]))
        let object = try JSONSerialization.jsonObject(with: encoded) as? [String: Any]
        let events = object?["events"] as? [[String: Any]]
        XCTAssertEqual(events?.count, 1)
        XCTAssertNil(events?[0]["id"], "the wire format is exactly docs/device-api.md")
        XCTAssertEqual(events?[0]["type"] as? String, "wifi_connected")
        XCTAssertEqual(events?[0]["at"] as? String, JSONCoding.string(from: event.at))
    }

    func testQueuesAreSafeAcrossProcesses() throws {
        // Two stores over the same directory play the app and the monitor extension.
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("saidatela-queues-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let app = SharedStore(suiteName: "SaidatelaCoreTests.app.\(UUID().uuidString)", queueDirectory: directory)
        let monitor = SharedStore(suiteName: "SaidatelaCoreTests.monitor.\(UUID().uuidString)", queueDirectory: directory)

        app.enqueue(event: DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: "Home")))
        monitor.enqueue(event: DeviceEvent(type: .vpnConnected, data: DeviceEventData(name: "utun3")))

        let pending = app.pendingEvents
        XCTAssertEqual(pending.map { $0.type }, [.wifiConnected, .vpnConnected], "read-modify-write must not clobber the other process' items")
        XCTAssertEqual(Set(pending.map { $0.id }).count, 2)

        // Flushing removes exactly the sent batch by id, whatever arrives meanwhile.
        app.pendingEvents = app.pendingEvents.filter { event in !pending.contains(where: { $0.id == event.id }) }
        XCTAssertTrue(app.pendingEvents.isEmpty)
        XCTAssertTrue(monitor.pendingEvents.isEmpty, "both processes see the same queue")
    }

    func testCommandsAreHandledOnceEvenWhenRepeated() {
        let defaults = UserDefaults(suiteName: "SaidatelaCoreTests.commands.\(UUID().uuidString)")!
        let store = SharedStore(defaults: defaults)
        XCTAssertTrue(store.markCommandHandled("cmd_1"), "the first delivery runs the side effects")
        XCTAssertFalse(store.markCommandHandled("cmd_1"), "a repeated command (failed ack) must not notify again")
        XCTAssertTrue(store.markCommandHandled("cmd_2"))
    }

    func testRateLimiterHonorsRetryAfter() {
        let limiter = RateLimiter()
        let now = Date()
        XCTAssertNil(limiter.waitSeconds(now: now))

        limiter.register(retryAfterSeconds: 30, now: now)
        XCTAssertEqual(limiter.waitSeconds(now: now), 30)
        XCTAssertEqual(limiter.waitSeconds(now: now.addingTimeInterval(29)), 1)
        XCTAssertNil(limiter.waitSeconds(now: now.addingTimeInterval(30)), "the backoff ends with the Retry-After")

        // A 429 without a header falls back to the default and never shortens an ongoing backoff.
        limiter.register(retryAfterSeconds: nil, now: now)
        XCTAssertEqual(limiter.waitSeconds(now: now), limiter.defaultRetryAfterSeconds)
        limiter.register(retryAfterSeconds: 5, now: now)
        XCTAssertEqual(limiter.waitSeconds(now: now), limiter.defaultRetryAfterSeconds)
    }
}
