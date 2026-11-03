import Foundation

/// Errors produced by the device API client.
public enum APIError: Error, LocalizedError, Equatable {
    /// `401`: the device was revoked or unlinked, the app must unpair.
    case unauthorized
    /// `403`: forbidden (invalid pairing / deactivation code).
    case forbidden(message: String?)
    /// `409` on pairing: code already used.
    case conflict(message: String?)
    /// `429`: back off for the given number of seconds.
    case rateLimited(retryAfterSeconds: Int?)
    /// Any other non 2xx status.
    case server(statusCode: Int, message: String?)
    /// Transport failure (offline, timeout...).
    case network(description: String)
    /// Response body could not be decoded.
    case decoding(description: String)
    /// No device token available for an authenticated call.
    case notPaired
    /// Base URL missing or malformed.
    case invalidBaseURL

    // MARK: - LocalizedError

    public var errorDescription: String? {
        switch self {
        case .unauthorized: return String(localized: "This device is no longer linked.", bundle: .module)
        case .forbidden(let message): return message ?? String(localized: "Not allowed.", bundle: .module)
        case .conflict(let message): return message ?? String(localized: "This code was already used.", bundle: .module)
        case .rateLimited(let seconds):
            if let seconds = seconds { return String(localized: "Too many requests, retry in \(seconds) s.", bundle: .module) }
            return String(localized: "Too many requests, please retry later.", bundle: .module)
        case .server(let code, let message): return message ?? String(localized: "Server error (\(code)).", bundle: .module)
        case .network(let description): return String(localized: "Network error: \(description)", bundle: .module)
        case .decoding(let description): return String(localized: "Unexpected server response: \(description)", bundle: .module)
        case .notPaired: return String(localized: "Device is not paired.", bundle: .module)
        case .invalidBaseURL: return String(localized: "Invalid server address.", bundle: .module)
        }
    }

    /// True for errors where retrying later makes sense (offline, 5xx, 429).
    public var isRetryable: Bool {
        switch self {
        case .network, .rateLimited: return true
        case .server(let code, _): return code >= 500
        default: return false
        }
    }
}
