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

        try app.enqueue(event: DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: "Home")))
        try monitor.enqueue(event: DeviceEvent(type: .vpnConnected, data: DeviceEventData(name: "utun3")))

        let pending = app.pendingEvents
        XCTAssertEqual(pending.map { $0.type }, [.wifiConnected, .vpnConnected], "read-modify-write must not clobber the other process' items")
        XCTAssertEqual(Set(pending.map { $0.id }).count, 2)

        // Flushing removes exactly the sent batch by id, whatever arrives meanwhile.
        try app.removeEvents(withIds: Set(pending.map { $0.id }))
        XCTAssertTrue(app.pendingEvents.isEmpty)
        XCTAssertTrue(monitor.pendingEvents.isEmpty, "both processes see the same queue")

        // A concurrent enqueue during the flush survives the removal of the sent batch.
        try app.enqueue(event: DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: "Home")))
        let batch = app.pendingEvents
        try monitor.enqueue(event: DeviceEvent(type: .vpnConnected, data: DeviceEventData(name: "utun3")))
        try app.removeEvents(withIds: Set(batch.map { $0.id }))
        XCTAssertEqual(app.pendingEvents.map { $0.type }, [.vpnConnected], "events added mid-flush are preserved")
    }

    func testConcurrentEnqueuesLoseNothing() {
        // Hammer the same queue directory from two stores at once, like the app and the monitor
        // extension would: an implementation without cross-process coordination drops items here.
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("saidatela-races-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let app = SharedStore(suiteName: "SaidatelaCoreTests.app.\(UUID().uuidString)", queueDirectory: directory)
        let monitor = SharedStore(suiteName: "SaidatelaCoreTests.monitor.\(UUID().uuidString)", queueDirectory: directory)
        let enqueues = 50
        DispatchQueue.concurrentPerform(iterations: enqueues * 2) { index in
            let store = index % 2 == 0 ? app : monitor
            try? store.enqueue(event: DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: "net-\(index)")))
        }
        let pending = app.pendingEvents
        XCTAssertEqual(pending.count, enqueues * 2, "every concurrent enqueue must survive")
        XCTAssertEqual(Set(pending.map { $0.id }).count, enqueues * 2, "no duplicate ids")
        XCTAssertEqual(monitor.pendingEvents.count, enqueues * 2, "both processes see the same queue")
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
        XCTAssertNil(limiter.waitSeconds(for: "/api/device/time-request", now: now))

        limiter.register(retryAfterSeconds: 30, for: "/api/device/time-request", now: now)
        XCTAssertEqual(limiter.waitSeconds(for: "/api/device/time-request", now: now), 30)
        XCTAssertEqual(limiter.waitSeconds(for: "/api/device/time-request", now: now.addingTimeInterval(29)), 1)
        XCTAssertNil(limiter.waitSeconds(for: "/api/device/time-request", now: now.addingTimeInterval(30)), "the backoff ends with the Retry-After")

        // A 429 without a header falls back to the default and never shortens an ongoing backoff.
        limiter.register(retryAfterSeconds: nil, for: "/api/device/time-request", now: now)
        XCTAssertEqual(limiter.waitSeconds(for: "/api/device/time-request", now: now), limiter.defaultRetryAfterSeconds)
        limiter.register(retryAfterSeconds: 5, for: "/api/device/time-request", now: now)
        XCTAssertEqual(limiter.waitSeconds(for: "/api/device/time-request", now: now), limiter.defaultRetryAfterSeconds)
    }

    func testRateLimiterScopesBackoffPerPath() {
        let limiter = RateLimiter()
        let now = Date()
        // A throttled time request (up to an hour on the server) must not delay protection reports.
        limiter.register(retryAfterSeconds: 3600, for: "/api/device/time-request", now: now)
        XCTAssertNotNil(limiter.waitSeconds(for: "/api/device/time-request", now: now))
        XCTAssertNil(limiter.waitSeconds(for: "/api/device/protection", now: now), "other paths keep working")
        XCTAssertNil(limiter.waitSeconds(for: "/api/device/heartbeat", now: now), "other paths keep working")
    }

    func testRateLimiterSharesDeadlinesAcrossProcesses() {
        // The app and the monitor extension each own a limiter over the same backing: a 429 seen by one
        // must stop the other from hitting the same path.
        var persisted: [String: Date] = [:]
        let persistence = RateLimitPersistence(load: { persisted[$0] }, save: { persisted[$0] = $1 }, clear: { persisted.removeAll() })
        let app = RateLimiter(persistence: persistence)
        let monitor = RateLimiter(persistence: persistence)
        let now = Date()
        app.register(retryAfterSeconds: 60, for: "/api/device/heartbeat", now: now)
        XCTAssertEqual(monitor.waitSeconds(for: "/api/device/heartbeat", now: now), 60, "the extension honors the app's backoff")
        XCTAssertNil(monitor.waitSeconds(for: "/api/device/protection", now: now), "other paths keep working")
    }

    func testCorruptQueueIsLeftUntouched() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("saidatela-corrupt-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("events.json")
        let original = Data("not-json".utf8)
        try original.write(to: url)
        let file = CoordinatedFile<[DeviceEvent]>(url: url)

        XCTAssertThrowsError(try file.read()) { error in
            guard case CoordinatedFileError.unreadable = error else {
                return XCTFail("expected unreadable, got \(error)")
            }
        }
        XCTAssertThrowsError(try file.mutate { events in
            events = (events ?? []) + [DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: "Home"))]
        }) { error in
            guard case CoordinatedFileError.unreadable = error else {
                return XCTFail("expected unreadable, got \(error)")
            }
        }
        XCTAssertEqual(try Data(contentsOf: url), original, "an unreadable queue must not be replaced")
    }

    func testFailedQueueWriteThrows() throws {
        let blocker = FileManager.default.temporaryDirectory.appendingPathComponent("saidatela-blocker-\(UUID().uuidString)")
        try Data("not-a-directory".utf8).write(to: blocker)
        defer { try? FileManager.default.removeItem(at: blocker) }
        let file = CoordinatedFile<[DeviceEvent]>(url: blocker.appendingPathComponent("events.json"))
        XCTAssertThrowsError(try file.write([DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: "Home"))])) { error in
            guard case CoordinatedFileError.persistenceFailed = error else {
                return XCTFail("expected persistenceFailed, got \(error)")
            }
        }
    }
}
