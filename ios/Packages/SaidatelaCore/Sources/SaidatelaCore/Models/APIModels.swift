import Foundation

// Request and response bodies of the device API (see docs/device-api.md).

/// `POST /api/device/pair` body.
public struct PairRequest: Codable, Equatable, Sendable {
    public var code: String
    public var platform: String
    public var name: String
    public var model: String
    public var osVersion: String
    public var appVersion: String
    public var pushToken: String?

    public init(code: String, platform: String = "ios", name: String, model: String, osVersion: String, appVersion: String, pushToken: String? = nil) {
        self.code = code
        self.platform = platform
        self.name = name
        self.model = model
        self.osVersion = osVersion
        self.appVersion = appVersion
        self.pushToken = pushToken
    }
}

/// `POST /api/device/pair` response.
public struct PairResponse: Codable, Equatable, Sendable {
    public var deviceToken: String
    public var state: DeviceState

    public init(deviceToken: String, state: DeviceState) {
        self.deviceToken = deviceToken
        self.state = state
    }
}

/// Network information reported in the heartbeat.
public struct NetworkInfo: Codable, Equatable, Sendable {
    /// `wifi`, `cellular`, `wired`, `none` or `unknown`.
    public var type: String
    public var ssid: String?

    public init(type: String, ssid: String? = nil) {
        self.type = type
        self.ssid = ssid
    }
}

/// VPN information reported in the heartbeat.
public struct VpnInfo: Codable, Equatable, Sendable {
    public var active: Bool
    public var name: String?

    public init(active: Bool, name: String? = nil) {
        self.active = active
        self.name = name
    }
}

/// Protection summary reported in the heartbeat.
public struct ProtectionReport: Codable, Equatable, Sendable {
    public var active: Bool
    public var reactivateAt: Date?

    public init(active: Bool, reactivateAt: Date? = nil) {
        self.active = active
        self.reactivateAt = reactivateAt
    }
}

/// `POST /api/device/heartbeat` body. `usedSecondsToday` is a total for `date`, not a delta.
public struct HeartbeatRequest: Codable, Equatable, Sendable {
    public var date: LocalDate
    public var usedSecondsToday: Int
    public var foregroundApp: String?
    public var batteryLevel: Int?
    public var network: NetworkInfo?
    public var vpn: VpnInfo?
    public var protection: ProtectionReport?
    public var appVersion: String?
    public var osVersion: String?
    public var missingPermissions: [String]?

    public init(date: LocalDate, usedSecondsToday: Int, foregroundApp: String? = nil, batteryLevel: Int? = nil, network: NetworkInfo? = nil, vpn: VpnInfo? = nil, protection: ProtectionReport? = nil, appVersion: String? = nil, osVersion: String? = nil, missingPermissions: [String]? = nil) {
        self.date = date
        self.usedSecondsToday = usedSecondsToday
        self.foregroundApp = foregroundApp
        self.batteryLevel = batteryLevel
        self.network = network
        self.vpn = vpn
        self.protection = protection
        self.appVersion = appVersion
        self.osVersion = osVersion
        self.missingPermissions = missingPermissions
    }
}

/// Timeline event type. Clients never send `app_installed`.
public enum DeviceEventType: String, Codable, Equatable, Sendable {
    case wifiConnected = "wifi_connected"
    case vpnConnected = "vpn_connected"
    case protectionDisabled = "protection_disabled"
    case protectionEnabled = "protection_enabled"
}

/// Free form event data (`ssid`, `name`, `method`, `reactivateAt`).
public struct DeviceEventData: Codable, Equatable, Sendable {
    public var ssid: String?
    public var name: String?
    public var method: String?
    public var reactivateAt: Date?

    public init(ssid: String? = nil, name: String? = nil, method: String? = nil, reactivateAt: Date? = nil) {
        self.ssid = ssid
        self.name = name
        self.method = method
        self.reactivateAt = reactivateAt
    }
}

/// A single timeline event. The local `id` round-trips through storage so the offline queue keeps stable
/// identities across encode/decode (idempotent sends); on the wire the id is never sent, see `EventPayload`.
public struct DeviceEvent: Codable, Equatable, Identifiable, Sendable {
    /// Local id used to deduplicate the offline queue, never sent to the server.
    public var id: UUID
    public var type: DeviceEventType
    public var at: Date
    public var data: DeviceEventData

    public init(id: UUID = UUID(), type: DeviceEventType, at: Date = Date(), data: DeviceEventData = DeviceEventData()) {
        self.id = id
        self.type = type
        self.at = at
        self.data = data
    }

    private enum CodingKeys: String, CodingKey {
        case id, type, at, data
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        // Only absent when the event comes from a payload without ids: keep it decodable either way.
        id = try c.decodeIfPresent(UUID.self, forKey: .id) ?? UUID()
        type = try c.decode(DeviceEventType.self, forKey: .type)
        at = try c.decode(Date.self, forKey: .at)
        data = try c.decodeIfPresent(DeviceEventData.self, forKey: .data) ?? DeviceEventData()
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(type, forKey: .type)
        try c.encode(at, forKey: .at)
        try c.encode(data, forKey: .data)
    }
}

/// Wire copy of a timeline event for `POST /api/device/events`: exactly the fields of the contract,
/// without the local queue id.
public struct EventPayload: Codable, Equatable, Sendable {
    public var type: DeviceEventType
    public var at: Date
    public var data: DeviceEventData

    public init(type: DeviceEventType, at: Date, data: DeviceEventData) {
        self.type = type
        self.at = at
        self.data = data
    }

    public init(event: DeviceEvent) {
        self.type = event.type
        self.at = event.at
        self.data = event.data
    }
}

/// `POST /api/device/events` body.
public struct EventsRequest: Codable, Equatable, Sendable {
    public var events: [EventPayload]

    public init(events: [EventPayload]) {
        self.events = events
    }

    /// Builds the wire body from queued events (their local ids are dropped).
    public init(events: [DeviceEvent]) {
        self.events = events.map(EventPayload.init(event:))
    }
}

/// `POST /api/device/events` response.
public struct EventsResponse: Codable, Equatable, Sendable {
    public var accepted: Int
}

/// Installed app entry for `PUT /api/device/apps` (always empty on iOS).
public struct InstalledApp: Codable, Equatable, Sendable {
    public var appId: String
    public var name: String
    public var version: String?

    public init(appId: String, name: String, version: String? = nil) {
        self.appId = appId
        self.name = name
        self.version = version
    }
}

/// `PUT /api/device/apps` body.
public struct AppsRequest: Codable, Equatable, Sendable {
    public var apps: [InstalledApp]

    public init(apps: [InstalledApp]) {
        self.apps = apps
    }
}

/// `PUT /api/device/apps` response.
public struct AppsResponse: Codable, Equatable, Sendable {
    public var count: Int
    public var installed: [String]
}

/// `POST /api/device/location` body.
public struct LocationRequest: Codable, Equatable, Sendable {
    public var latitude: Double
    public var longitude: Double
    public var accuracyMeters: Double
    public var at: Date
    /// `manual` for a guardian locate command, `auto` for background movement updates.
    public var trigger: String
    public var address: String?

    public init(latitude: Double, longitude: Double, accuracyMeters: Double, at: Date, trigger: String = "manual", address: String? = nil) {
        self.latitude = latitude
        self.longitude = longitude
        self.accuracyMeters = accuracyMeters
        self.at = at
        self.trigger = trigger
        self.address = address
    }

    private enum CodingKeys: String, CodingKey { case latitude, longitude, accuracyMeters, at, trigger, address }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        latitude = try c.decode(Double.self, forKey: .latitude)
        longitude = try c.decode(Double.self, forKey: .longitude)
        accuracyMeters = try c.decode(Double.self, forKey: .accuracyMeters)
        at = try c.decode(Date.self, forKey: .at)
        trigger = try c.decodeIfPresent(String.self, forKey: .trigger) ?? "manual"
        address = try c.decodeIfPresent(String.self, forKey: .address)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(latitude, forKey: .latitude)
        try c.encode(longitude, forKey: .longitude)
        try c.encode(accuracyMeters, forKey: .accuracyMeters)
        try c.encode(at, forKey: .at)
        try c.encode(trigger, forKey: .trigger)
        try c.encodeIfPresent(address, forKey: .address)
    }
}

/// `POST /api/device/push-token` body.
public struct PushTokenRequest: Codable, Equatable, Sendable {
    public var token: String
    public var provider: String

    public init(token: String, provider: String = "fcm") {
        self.token = token
        self.provider = provider
    }
}

/// `POST /api/device/protection` body (guardian code pause and re-activation).
public struct ProtectionRequest: Codable, Equatable, Sendable {
    public var active: Bool
    /// `code` when pausing, `auto` or `manual` when re-activating.
    public var method: String
    /// Mandatory when pausing: 10, 60 or 1440.
    public var reactivateAfterMinutes: Int?

    public init(active: Bool, method: String, reactivateAfterMinutes: Int? = nil) {
        self.active = active
        self.method = method
        self.reactivateAfterMinutes = reactivateAfterMinutes
    }
}

/// Response of `POST /api/device/protection`.
public struct ProtectionResponse: Codable, Equatable, Sendable {
    public var protection: ProtectionState
}
/// `POST /api/device/commands/{id}/ack` body.
public struct AckRequest: Codable, Equatable, Sendable {

    public var result: String
    public var error: String?

    public init(result: String, error: String? = nil) {
        self.result = result
        self.error = error
    }

    /// Successful acknowledgement.
    public static let ok = AckRequest(result: "ok")

    /// Failed acknowledgement with a reason.
    public static func failed(_ error: String) -> AckRequest {
        return AckRequest(result: "failed", error: error)
    }
}

/// Empty `{}` body (`POST /api/device/bonus`).
public struct EmptyBody: Codable, Equatable, Sendable {
    public init() {}
}

/// Generic `{"ok": true}` response.
public struct OkResponse: Codable, Equatable, Sendable {
    public var ok: Bool
    /// Set by `POST /api/device/location` when an automatic fix was dropped by the server policy.
    public var ignored: Bool?
    public var reason: String?
}

/// `POST /api/device/time-request` body (extra-time request from the block screen).
public struct TimeRequestBody: Codable, Equatable, Sendable {
    public var minutes: Int

    public init(minutes: Int) {
        self.minutes = minutes
    }
}

/// An extra-time request, see docs/device-api.md "Extra-time requests".
public struct TimeRequest: Codable, Equatable, Sendable {
    public var id: String
    public var childId: String
    public var deviceId: String
    public var date: String
    public var minutes: Int
    /// `pending`, `approved`, `denied` or `expired`.
    public var status: String
    public var createdAt: Date?
    public var decidedAt: Date?

    public init(id: String, childId: String, deviceId: String, date: String, minutes: Int, status: String, createdAt: Date? = nil, decidedAt: Date? = nil) {
        self.id = id
        self.childId = childId
        self.deviceId = deviceId
        self.date = date
        self.minutes = minutes
        self.status = status
        self.createdAt = createdAt
        self.decidedAt = decidedAt
    }
}

/// `GET /api/device/time-requests/current` response.
public struct CurrentTimeRequestResponse: Codable, Equatable, Sendable {
    public var request: TimeRequest?

    public init(request: TimeRequest? = nil) {
        self.request = request
    }
}

/// Error body returned by the server.
public struct ServerErrorBody: Codable, Equatable, Sendable {
    public var statusCode: Int?
    public var statusMessage: String?
    /// `statusMessage` localized per `Accept-Language`.
    public var message: String?
}
