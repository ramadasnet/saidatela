import Foundation

/// Human readable durations for the child UI and notifications.
public enum DurationFormatting {
    /// `2h 15m`, `45m`, `< 1m`; nil seconds render as `Unlimited`.
    public static func remaining(_ seconds: Int?) -> String {
        guard let seconds = seconds else { return "Unlimited" }
        if seconds <= 0 { return "0m" }
        if seconds < 60 { return "< 1m" }
        let hours = seconds / 3600
        let minutes = (seconds % 3600) / 60
        if hours > 0 && minutes > 0 { return "\(hours)h \(minutes)m" }
        if hours > 0 { return "\(hours)h" }
        return "\(minutes)m"
    }

    /// `10 min`, `1 hour`, `24 hours` for the re-activation presets.
    public static func preset(minutes: Int) -> String {
        switch minutes {
        case 60: return "1 hour"
        case 1440: return "24 hours"
        default:
            if minutes % 60 == 0 { return "\(minutes / 60) hours" }
            return "\(minutes) min"
        }
    }
}
