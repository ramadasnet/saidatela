import Foundation

/// Weekday as used by the device API (`mon` ... `sun`).
public enum Weekday: String, Codable, CaseIterable, Hashable, Sendable {
    case mon, tue, wed, thu, fri, sat, sun

    // MARK: - Calendar mapping

    /// Builds a weekday from a `Calendar` weekday component (1 = Sunday ... 7 = Saturday).
    public init?(calendarWeekday: Int) {
        switch calendarWeekday {
        case 1: self = .sun
        case 2: self = .mon
        case 3: self = .tue
        case 4: self = .wed
        case 5: self = .thu
        case 6: self = .fri
        case 7: self = .sat
        default: return nil
        }
    }

    /// Short label in the user's language (`Mon`, `seg.`, `Mo.`).
    public var label: String {
        // `shortWeekdaySymbols` starts on Sunday, `allCases` on Monday.
        let index = ((Weekday.allCases.firstIndex(of: self) ?? 0) + 1) % 7
        return Calendar.current.shortWeekdaySymbols[index]
    }
}
