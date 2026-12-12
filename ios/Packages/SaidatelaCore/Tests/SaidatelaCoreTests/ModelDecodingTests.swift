import XCTest
@testable import SaidatelaCore

/// Decoding of the JSON samples from docs/device-api.md.
final class ModelDecodingTests: XCTestCase {
    func testDeviceStateSampleDecodes() throws {
        let state = try Fixtures.state()

        XCTAssertEqual(state.revision, "2026-09-16T18:22:10.000Z")
        XCTAssertEqual(JSONCoding.string(from: state.serverTime), "2026-09-16T19:00:00.000Z")
        XCTAssertEqual(state.timezone, "Europe/Berlin")
        XCTAssertEqual(state.device.childName, "Lucas")
        XCTAssertTrue(state.protection.active)
        XCTAssertNil(state.protection.reactivateAt)

        XCTAssertEqual(state.allowance.date, LocalDate(year: 2026, month: 9, day: 16))
        XCTAssertEqual(state.allowance.dailyLimitSeconds, 7200)
        XCTAssertEqual(state.allowance.extraSeconds, 600)
        XCTAssertEqual(state.allowance.remainingSeconds, 4400)
        XCTAssertFalse(state.allowance.holiday)

        XCTAssertEqual(state.window, TimeWindow(start: ClockTime(hour: 8, minute: 0), end: ClockTime(hour: 21, minute: 0)))

        XCTAssertEqual(state.config.dailyLimitSeconds(for: .fri), 180 * 60)
        XCTAssertNil(state.config.window(for: .tue), "tue is null -> unrestricted")
        XCTAssertEqual(state.config.window(for: .sat)?.end, ClockTime(hour: 22, minute: 0))

        XCTAssertEqual(state.config.holiday?.enabled, true)
        XCTAssertEqual(state.config.holiday?.startDate, LocalDate(string: "2026-12-20"))
        XCTAssertEqual(state.config.holiday?.dailyLimitMinutes, 300)

        XCTAssertEqual(state.config.apps.count, 2)
        XCTAssertEqual(state.config.apps[0].policy, .allowAlways)
        XCTAssertEqual(state.config.apps[1].policy, .block)
        XCTAssertTrue(state.config.system.storeBlocked)
        XCTAssertFalse(state.config.system.settingsBlocked)
        XCTAssertEqual(state.config.nextDns?.dohURL?.absoluteString, "https://dns.nextdns.io/abc123")
        XCTAssertFalse(state.config.privacyMode)

        XCTAssertEqual(state.config.schedules.count, 2)
        XCTAssertEqual(state.config.schedules[0].action, .allowOnly)
        XCTAssertEqual(state.config.schedules[0].days, [.mon, .tue, .wed, .thu, .fri])
        XCTAssertEqual(state.config.schedules[1].action, .blockAll)

        XCTAssertEqual(state.commands.count, 1)
        XCTAssertEqual(state.commands[0].type, .locate)
        XCTAssertEqual(state.commands[0].id, "cmd_1")
        XCTAssertNil(state.allowAllAppsUntil)
        XCTAssertFalse(state.forceBlocked)
        XCTAssertNil(state.forceBlockedUntil)
        XCTAssertEqual(state.guardianCode, GuardianCodeSettings(secret: "MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTI", digits: 8, periodSeconds: 60, toleranceSteps: 3))
    }

    func testManualBlockDecodes() throws {
        let json = Fixtures.deviceStateJSON.replacingOccurrences(of: "\"allowAllAppsUntil\": null", with: "\"allowAllAppsUntil\": null,\n    \"forceBlocked\": true,\n    \"forceBlockedUntil\": \"2026-09-16T19:00:00.000Z\"")
        let state = try JSONCoding.decoder.decode(DeviceState.self, from: Data(json.utf8))
        XCTAssertTrue(state.forceBlocked)
        XCTAssertEqual(state.forceBlockedUntil, Fixtures.berlin("21:00"))
        XCTAssertTrue(state.isForceBlocked(at: Fixtures.berlin("20:59")))
        XCTAssertFalse(state.isForceBlocked(at: Fixtures.berlin("21:00")))
    }

    func testPrivacyModeDecodesAndDefaultsForLegacyState() throws {
        let enabledJSON = Fixtures.deviceStateJSON.replacingOccurrences(of: "\"dailyLimitMinutes\"", with: "\"privacyMode\": true,\n            \"dailyLimitMinutes\"")
        XCTAssertTrue(try JSONCoding.decoder.decode(DeviceState.self, from: Data(enabledJSON.utf8)).config.privacyMode)
        XCTAssertFalse(try Fixtures.state().config.privacyMode)
    }

    func testLocationTriggerDefaultsForLegacyPayload() throws {
        let json = "\"latitude\": 1, \"longitude\": 2, \"accuracyMeters\": 3, \"at\": \"2026-09-16T19:00:00.000Z\""
        let request = try JSONCoding.decoder.decode(LocationRequest.self, from: Data("{\(json)}".utf8))
        XCTAssertEqual(request.trigger, "manual")
        XCTAssertNil(request.address)
        let addressed = try JSONCoding.decoder.decode(LocationRequest.self, from: Data("{\(json), \"address\": \"Main Street 12, Berlin\"}".utf8))
        XCTAssertEqual(addressed.address, "Main Street 12, Berlin")
        XCTAssertEqual(try JSONCoding.decoder.decode(LocationRequest.self, from: JSONCoding.encoder.encode(addressed)), addressed)
    }

    func testAutomaticLocationDefaultsOffAndDecodes() throws {
        XCTAssertFalse(try Fixtures.state().config.autoLocation)
        let enabledJSON = Fixtures.deviceStateJSON.replacingOccurrences(of: "\"dailyLimitMinutes\"", with: "\"autoLocation\": true,\n            \"dailyLimitMinutes\"")
        XCTAssertTrue(try JSONCoding.decoder.decode(DeviceState.self, from: Data(enabledJSON.utf8)).config.autoLocation)
        let response = try JSONCoding.decoder.decode(OkResponse.self, from: Data("{\"ok\":true,\"ignored\":true,\"reason\":\"plan\"}".utf8))
        XCTAssertEqual(response.reason, "plan")
        XCTAssertEqual(response.ignored, true)
    }

    func testStateWithoutGuardianCodeDecodes() throws {
        let legacy = Fixtures.deviceStateJSON.replacingOccurrences(of: Fixtures.guardianCodeJSON, with: "")
        XCTAssertNil(try JSONCoding.decoder.decode(DeviceState.self, from: Data(legacy.utf8)).guardianCode)
    }

    func testTimeBonusesDecode() throws {
        let state = try Fixtures.state()
        XCTAssertEqual(state.config.bonuses, BonusConfig(count: 5, period: .month, minutes: 30, maxPerDay: 2))
        XCTAssertEqual(state.bonuses, BonusStatus(count: 5, period: .month, minutes: 30, maxPerDay: 2, periodStart: LocalDate(year: 2026, month: 9, day: 1), periodEnd: LocalDate(year: 2026, month: 9, day: 30), usedInPeriod: 3, usedToday: 1, remaining: 2, availableToday: 1))
        XCTAssertEqual(state.bonuses?.canUseToday, true)
        XCTAssertEqual(state.bonuses?.periodUsedUp, false)
        // A missing timeRequests (older servers) means the child may still ask for more time.
        XCTAssertEqual(state.bonuses?.timeRequests, true)
        let noRequests = Fixtures.deviceStateJSON
            .replacingOccurrences(of: "\"remaining\": 2, \"availableToday\": 1", with: "\"remaining\": 2, \"availableToday\": 1, \"timeRequests\": false")
        XCTAssertEqual(try JSONCoding.decoder.decode(DeviceState.self, from: Data(noRequests.utf8)).bonuses?.timeRequests, false)
        XCTAssertEqual(state.config.bonuses?.timeRequests, true)
        let configNoRequests = Fixtures.deviceStateJSON
            .replacingOccurrences(of: "\"minutes\": 30, \"maxPerDay\": 2},", with: "\"minutes\": 30, \"maxPerDay\": 2, \"timeRequests\": false},")
        XCTAssertEqual(try JSONCoding.decoder.decode(DeviceState.self, from: Data(configNoRequests.utf8)).config.bonuses?.timeRequests, false)

        let week = Fixtures.deviceStateJSON
            .replacingOccurrences(of: "\"period\": \"month\"", with: "\"period\": \"week\"")
            .replacingOccurrences(of: "\"remaining\": 2, \"availableToday\": 1", with: "\"remaining\": 0, \"availableToday\": 0")
        let usedUp = try JSONCoding.decoder.decode(DeviceState.self, from: Data(week.utf8))
        XCTAssertEqual(usedUp.config.bonuses?.period, .week)
        XCTAssertEqual(usedUp.bonuses?.period, .week)
        XCTAssertEqual(usedUp.bonuses?.canUseToday, false)
        XCTAssertEqual(usedUp.bonuses?.periodUsedUp, true)
    }

    func testStateWithoutBonusesDecodes() throws {
        let legacy = Fixtures.deviceStateJSON
            .replacingOccurrences(of: Fixtures.configBonusesJSON, with: "")
            .replacingOccurrences(of: Fixtures.bonusesJSON, with: "")
        let state = try JSONCoding.decoder.decode(DeviceState.self, from: Data(legacy.utf8))
        XCTAssertNil(state.config.bonuses)
        XCTAssertNil(state.bonuses)

        let nulls = Fixtures.deviceStateJSON
            .replacingOccurrences(of: Fixtures.configBonusesJSON, with: "\n\"bonuses\": null,")
            .replacingOccurrences(of: Fixtures.bonusesJSON, with: ", \"bonuses\": null")
        let cleared = try JSONCoding.decoder.decode(DeviceState.self, from: Data(nulls.utf8))
        XCTAssertNil(cleared.config.bonuses)
        XCTAssertNil(cleared.bonuses)
    }

    func testPairResponseDecodes() throws {
        let response = try JSONCoding.decoder.decode(PairResponse.self, from: Data(Fixtures.pairResponseJSON.utf8))
        XCTAssertEqual(response.deviceToken, "abc")
        XCTAssertEqual(response.state.device.childName, "Lucas")
    }

    func testStateRoundTripsThroughStorageEncoding() throws {
        let state = try Fixtures.state()
        let data = try JSONCoding.encoder.encode(state)
        let decoded = try JSONCoding.decoder.decode(DeviceState.self, from: data)
        XCTAssertEqual(decoded, state)
    }

    func testLocationSchedulesRoundTripThroughCachedDeviceState() throws {
        var state = try Fixtures.state()
        let schedule = LocationSchedule(id: "geo_1", name: "Guitar", days: [.mon], start: ClockTime(hour: 15, minute: 0), end: ClockTime(hour: 16, minute: 0), latitude: 52.5, longitude: 13.4, radiusMeters: 250)
        state.config.locationSchedules = [schedule]

        let data = try JSONCoding.encoder.encode(state)
        let cached = try JSONCoding.decoder.decode(DeviceState.self, from: data)
        XCTAssertEqual(cached.config.locationSchedules, [schedule])
    }

    func testEventsSampleRoundTrip() throws {
        let request = try JSONCoding.decoder.decode(EventsRequest.self, from: Data(Fixtures.eventsJSON.utf8))
        XCTAssertEqual(request.events.count, 4)
        XCTAssertEqual(request.events[0].type, .wifiConnected)
        XCTAssertEqual(request.events[0].data.ssid, "Home")
        XCTAssertEqual(request.events[2].data.method, "code")
        XCTAssertEqual(request.events[2].data.reactivateAt.map(JSONCoding.string(from:)), "2026-09-16T19:10:00.000Z")

        // Encoded events must not leak the local id and must keep the millisecond timestamps.
        let encoded = try JSONCoding.encoder.encode(request)
        let object = try JSONSerialization.jsonObject(with: encoded) as? [String: Any]
        let events = object?["events"] as? [[String: Any]]
        XCTAssertEqual(events?.count, 4)
        XCTAssertNil(events?[0]["id"])
        XCTAssertEqual(events?[0]["at"] as? String, "2026-09-16T18:00:00.000Z")
    }

    func testUnknownEnumValuesAreTolerated() throws {
        let json = """
        {"id": "x", "type": "teleport", "payload": {"minutes": 5}, "createdAt": "2026-09-16T18:59:00Z"}
        """
        let command = try JSONCoding.decoder.decode(DeviceCommand.self, from: Data(json.utf8))
        XCTAssertEqual(command.type, .unknown)
        XCTAssertEqual(command.payload.minutes, 5)
    }

    func testUnlimitedAllowanceDecodesNulls() throws {
        let json = """
        {"date": "2026-09-16", "dailyLimitSeconds": null, "extraSeconds": 0, "usedSeconds": 10, "remainingSeconds": null, "holiday": false}
        """
        let allowance = try JSONCoding.decoder.decode(Allowance.self, from: Data(json.utf8))
        XCTAssertTrue(allowance.isUnlimited)
        XCTAssertNil(allowance.remainingSeconds)
    }

    func testRequestBodiesMatchContractFieldNames() throws {
        let heartbeat = HeartbeatRequest(date: LocalDate(string: "2026-09-16")!, usedSecondsToday: 1260, network: NetworkInfo(type: "wifi", ssid: "Home"), vpn: VpnInfo(active: false), protection: ProtectionReport(active: true), appVersion: "1.0.0", osVersion: "17.0")
        let object = try JSONSerialization.jsonObject(with: JSONCoding.encoder.encode(heartbeat)) as? [String: Any]
        XCTAssertEqual(object?["date"] as? String, "2026-09-16")
        XCTAssertEqual(object?["usedSecondsToday"] as? Int, 1260)
        XCTAssertEqual((object?["network"] as? [String: Any])?["ssid"] as? String, "Home")

        let protection = ProtectionRequest(active: false, method: "code", reactivateAfterMinutes: 1440)
        let protectionObject = try JSONSerialization.jsonObject(with: JSONCoding.encoder.encode(protection)) as? [String: Any]
        XCTAssertEqual(protectionObject?["method"] as? String, "code")
        XCTAssertEqual(protectionObject?["reactivateAfterMinutes"] as? Int, 1440)

        XCTAssertEqual(String(decoding: try JSONCoding.encoder.encode(EmptyBody()), as: UTF8.self), "{}")

        let ack = AckRequest.failed("Location permission denied")
        let ackObject = try JSONSerialization.jsonObject(with: JSONCoding.encoder.encode(ack)) as? [String: Any]
        XCTAssertEqual(ackObject?["result"] as? String, "failed")
        XCTAssertEqual(ackObject?["error"] as? String, "Location permission denied")
    }

    func testHeartbeatMissingPermissionsEncoding() throws {
        let withMissing = HeartbeatRequest(date: LocalDate(string: "2026-09-16")!, usedSecondsToday: 10, missingPermissions: ["screen_time", "notifications"])
        let object = try JSONSerialization.jsonObject(with: JSONCoding.encoder.encode(withMissing)) as? [String: Any]
        XCTAssertEqual(object?["missingPermissions"] as? [String], ["screen_time", "notifications"])

        let cleared = HeartbeatRequest(date: LocalDate(string: "2026-09-16")!, usedSecondsToday: 10, missingPermissions: [])
        let clearedObject = try JSONSerialization.jsonObject(with: JSONCoding.encoder.encode(cleared)) as? [String: Any]
        XCTAssertEqual(clearedObject?["missingPermissions"] as? [String], [])

        let minimal = HeartbeatRequest(date: LocalDate(string: "2026-09-16")!, usedSecondsToday: 10)
        let minimalObject = try JSONSerialization.jsonObject(with: JSONCoding.encoder.encode(minimal)) as? [String: Any]
        XCTAssertNil(minimalObject?["missingPermissions"])
    }

    func testErrorMapping() throws {
        XCTAssertThrowsError(try APIClient.validate(status: 401, headers: [:], data: Data())) { error in
            XCTAssertEqual(error as? APIError, .unauthorized)
        }
        let body = Data("{\"statusCode\": 403, \"statusMessage\": \"Invalid pairing code\"}".utf8)
        XCTAssertThrowsError(try APIClient.validate(status: 403, headers: [:], data: body)) { error in
            XCTAssertEqual(error as? APIError, .forbidden(message: "Invalid pairing code"))
        }
        let localized = Data("{\"statusCode\": 403, \"statusMessage\": \"Invalid pairing code\", \"message\": \"Código de pareamento inválido\"}".utf8)
        XCTAssertThrowsError(try APIClient.validate(status: 403, headers: [:], data: localized)) { error in
            XCTAssertEqual(error as? APIError, .forbidden(message: "Código de pareamento inválido"))
        }
        let emptyMessage = Data("{\"statusCode\": 409, \"statusMessage\": \"Code already used\", \"message\": \"\"}".utf8)
        XCTAssertThrowsError(try APIClient.validate(status: 409, headers: [:], data: emptyMessage)) { error in
            XCTAssertEqual(error as? APIError, .conflict(message: "Code already used"))
        }
        XCTAssertThrowsError(try APIClient.validate(status: 429, headers: ["Retry-After": "30"], data: Data())) { error in
            XCTAssertEqual(error as? APIError, .rateLimited(retryAfterSeconds: 30))
        }
        XCTAssertNoThrow(try APIClient.validate(status: 202, headers: [:], data: Data()))
    }

    func testPairingPayloadParsing() {
        let qr = PairingPayload.parse("saidatela://pair?code=ABCDEFGHJK&api=https://saidatela.com")
        XCTAssertEqual(qr?.code, "ABCDEFGHJK")
        XCTAssertEqual(qr?.apiBaseURL?.absoluteString, "https://saidatela.com")

        XCTAssertEqual(PairingPayload.parse(" abcd-efgh jk ")?.code, "ABCDEFGHJK")
        XCTAssertNil(PairingPayload.parse("ABCDEFGH10"), "0 and 1 are not allowed")
        XCTAssertNil(PairingPayload.parse("saidatela://pair?code=ABCDEFGHJK&api=javascript:alert(1)")?.apiBaseURL)
        XCTAssertNil(PairingPayload.parse("https://example.com"))
    }

    func testProtectionQueueDequeueKeepsReportsEnqueuedAfterTheSentReport() throws {
        let defaults = UserDefaults(suiteName: "SaidatelaCoreTests.queue.\(UUID().uuidString)")!
        let store = SharedStore(defaults: defaults)
        let first = ProtectionRequest(active: false, method: "code", reactivateAfterMinutes: 10)
        let second = ProtectionRequest(active: true, method: "manual")

        try store.enqueue(protectionReport: first)
        try store.enqueue(protectionReport: second)

        XCTAssertTrue(try store.dequeue(protectionReport: first))
        XCTAssertEqual(store.pendingProtectionReports, [second])
    }
}
