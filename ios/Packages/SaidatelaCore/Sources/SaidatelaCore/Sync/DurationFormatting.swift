import Foundation

/// Human readable durations for the child UI and notifications, localized from the package bundle.
public enum DurationFormatting {
    /// `2h 15m`, `45m`, `< 1m`; nil seconds render as `Unlimited`.
    public static func remaining(_ seconds: Int?) -> String {
        guard let seconds = seconds else { return String(localized: "Unlimited", bundle: .module) }
        if seconds > 0 && seconds < 60 { return String(localized: "< 1m", bundle: .module) }
        let hours = max(0, seconds) / 3600
        let minutes = (max(0, seconds) % 3600) / 60
        if hours > 0 && minutes > 0 { return String(localized: "\(hours)h \(minutes)m", bundle: .module) }
        if hours > 0 { return String(localized: "\(hours)h", bundle: .module) }
        return String(localized: "\(minutes)m", bundle: .module)
    }

    /// `10 min`, `1 hour`, `24 hours` for the re-activation presets.
    public static func preset(minutes: Int) -> String {
        if minutes > 0 && minutes % 60 == 0 { return String(localized: "\(minutes / 60) hours", bundle: .module) }
        return String(localized: "\(minutes) min", bundle: .module)
    }
}
