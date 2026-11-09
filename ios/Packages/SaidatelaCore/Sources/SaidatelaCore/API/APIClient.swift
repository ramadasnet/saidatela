import Foundation

/// Abstraction of the device API so services can be tested with fakes.
public protocol DeviceAPI: Sendable {
    func pair(_ request: PairRequest) async throws -> PairResponse
    func fetchState() async throws -> DeviceState
    func heartbeat(_ request: HeartbeatRequest) async throws -> DeviceState
    func sendEvents(_ events: [DeviceEvent]) async throws -> EventsResponse
    func replaceApps(_ apps: [InstalledApp]) async throws -> AppsResponse
    /// Returns `false` when the server accepted the request but ignored an automatic fix.
    func sendLocation(_ request: LocationRequest) async throws -> Bool
    func registerPushToken(_ request: PushTokenRequest) async throws
    func setProtection(_ request: ProtectionRequest) async throws -> ProtectionResponse
    func acknowledge(commandId: String, _ request: AckRequest) async throws
    func requestTime(_ request: TimeRequestBody) async throws -> TimeRequest
    func currentTimeRequest() async throws -> TimeRequest?
    func useBonus() async throws -> DeviceState
}

/// `URLSession` based implementation of the device API.
/// The base URL and the bearer token are resolved lazily on each call so re-pairing does not require a new client.
public final class APIClient: DeviceAPI, @unchecked Sendable {
    /// Resolves the current server origin (from the pairing QR or the app settings).
    public typealias BaseURLProvider = @Sendable () -> URL?
    /// Resolves the current device token from secure storage.
    public typealias TokenProvider = @Sendable () -> String?

    private let session: URLSession
    private let baseURLProvider: BaseURLProvider
    private let tokenProvider: TokenProvider
    private let userAgent: String
    /// Shared `429` backoff so every caller honors `Retry-After`.
    public let rateLimiter: RateLimiter

    // MARK: - Init

    public init(session: URLSession = APIClient.defaultSession(), userAgent: String = "Saidatela-iOS", rateLimiter: RateLimiter = RateLimiter(), baseURL: @escaping BaseURLProvider, token: @escaping TokenProvider) {
        self.session = session
        self.baseURLProvider = baseURL
        self.tokenProvider = token
        self.userAgent = userAgent
        self.rateLimiter = rateLimiter
    }

    /// Seconds left of the current `429` backoff for a request path, nil when requests are allowed.
    public func retryAfterRemaining(forPath path: String) -> Int? {
        return rateLimiter.waitSeconds(for: path)
    }

    /// Session with short timeouts suited for background execution.
    public static func defaultSession() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = 40
        config.waitsForConnectivity = false
        return URLSession(configuration: config)
    }

    // MARK: - Endpoints

    public func pair(_ request: PairRequest) async throws -> PairResponse {
        return try await send(method: "POST", path: "/api/device/pair", body: request, authenticated: false, expecting: PairResponse.self)
    }

    public func fetchState() async throws -> DeviceState {
        return try await send(method: "GET", path: "/api/device/state", body: Optional<Int>.none, authenticated: true, expecting: DeviceState.self)
    }

    public func heartbeat(_ request: HeartbeatRequest) async throws -> DeviceState {
        return try await send(method: "POST", path: "/api/device/heartbeat", body: request, authenticated: true, expecting: DeviceState.self)
    }

    public func sendEvents(_ events: [DeviceEvent]) async throws -> EventsResponse {
        return try await send(method: "POST", path: "/api/device/events", body: EventsRequest(events: events), authenticated: true, expecting: EventsResponse.self)
    }

    public func replaceApps(_ apps: [InstalledApp]) async throws -> AppsResponse {
        return try await send(method: "PUT", path: "/api/device/apps", body: AppsRequest(apps: apps), authenticated: true, expecting: AppsResponse.self)
    }

    public func sendLocation(_ request: LocationRequest) async throws -> Bool {
        let response = try await send(method: "POST", path: "/api/device/location", body: request, authenticated: true, expecting: OkResponse.self)
        return response.ignored != true
    }

    public func registerPushToken(_ request: PushTokenRequest) async throws {
        _ = try await send(method: "POST", path: "/api/device/push-token", body: request, authenticated: true, expecting: OkResponse.self)
    }

    public func setProtection(_ request: ProtectionRequest) async throws -> ProtectionResponse {
        return try await send(method: "POST", path: "/api/device/protection", body: request, authenticated: true, expecting: ProtectionResponse.self)
    }

    public func acknowledge(commandId: String, _ request: AckRequest) async throws {
        let encodedId = commandId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? commandId
        _ = try await send(method: "POST", path: "/api/device/commands/\(encodedId)/ack", body: request, authenticated: true, expecting: OkResponse.self)
    }

    /// Asks the parents for more time (block screen when the allowance is exhausted).
    public func requestTime(_ request: TimeRequestBody) async throws -> TimeRequest {
        return try await send(method: "POST", path: "/api/device/time-request", body: request, authenticated: true, expecting: TimeRequest.self)
    }

    /// Latest extra-time request of today, if any.
    public func currentTimeRequest() async throws -> TimeRequest? {
        let response = try await send(method: "GET", path: "/api/device/time-requests/current", body: Optional<Int>.none, authenticated: true, expecting: CurrentTimeRequestResponse.self)
        return response.request
    }

    /// Uses one time bonus now; returns the full device state with the new allowance and counters.
    public func useBonus() async throws -> DeviceState {
        return try await send(method: "POST", path: "/api/device/bonus", body: EmptyBody(), authenticated: true, expecting: DeviceState.self)
    }

    // MARK: - Transport

    /// Builds, sends and decodes a request, mapping HTTP errors to `APIError`.
    /// While a `429` backoff is running for this path no request to it leaves the device: the backoff is
    /// scoped per path so a throttled endpoint never delays the others.
    private func send<Body: Encodable, Response: Decodable>(method: String, path: String, body: Body?, authenticated: Bool, expecting: Response.Type) async throws -> Response {
        if let wait = rateLimiter.waitSeconds(for: path) {
            throw APIError.rateLimited(retryAfterSeconds: wait)
        }
        guard let base = baseURLProvider() else { throw APIError.invalidBaseURL }
        guard let url = URL(string: path, relativeTo: base)?.absoluteURL else { throw APIError.invalidBaseURL }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue(Self.acceptLanguage, forHTTPHeaderField: "Accept-Language")
        if authenticated {
            guard let token = tokenProvider(), !token.isEmpty else { throw APIError.notPaired }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body = body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONCoding.encoder.encode(body)
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw APIError.network(description: error.localizedDescription)
        }

        guard let http = response as? HTTPURLResponse else {
            throw APIError.network(description: "Not an HTTP response")
        }

        do {
            try Self.validate(status: http.statusCode, headers: http.allHeaderFields, data: data)
        } catch let error as APIError {
            // Remember the Retry-After deadline for this path so the next calls to it wait it out.
            if case .rateLimited(let retryAfter) = error {
                rateLimiter.register(retryAfterSeconds: retryAfter, for: path)
            }
            throw error
        }

        // Empty bodies are tolerated for generic ok responses.
        if data.isEmpty, Response.self == OkResponse.self, let ok = OkResponse(ok: true) as? Response {
            return ok
        }
        do {
            return try JSONCoding.decoder.decode(Response.self, from: data)
        } catch {
            throw APIError.decoding(description: String(describing: error))
        }
    }

    /// Language the app UI runs in, so the server localizes its error messages the same way.
    static let acceptLanguage = Bundle.main.preferredLocalizations.first { $0 != "Base" } ?? "en"

    /// Maps non 2xx statuses to typed errors. The localized `message` wins over the English `statusMessage`.
    static func validate(status: Int, headers: [AnyHashable: Any], data: Data) throws {
        guard !(200...299).contains(status) else { return }
        let body = try? JSONCoding.decoder.decode(ServerErrorBody.self, from: data)
        let message = [body?.message, body?.statusMessage].compactMap { $0 }.first { !$0.isEmpty }
        switch status {
        case 401: throw APIError.unauthorized
        case 403: throw APIError.forbidden(message: message)
        case 409: throw APIError.conflict(message: message)
        case 429:
            let retryAfter = (headers["Retry-After"] as? String).flatMap { Int($0) }
            throw APIError.rateLimited(retryAfterSeconds: retryAfter)
        default: throw APIError.server(statusCode: status, message: message)
        }
    }
}
