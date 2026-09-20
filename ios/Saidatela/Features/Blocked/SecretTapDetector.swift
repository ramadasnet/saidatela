import Foundation

/// Detects N taps within a short window (5 taps within 2 seconds reveal the unlock form on the blocked screen).
struct SecretTapDetector {
    let requiredTaps: Int
    let window: TimeInterval
    private var taps: [Date] = []

    init(requiredTaps: Int = 5, window: TimeInterval = 2) {
        self.requiredTaps = requiredTaps
        self.window = window
    }

    /// Registers a tap and returns true when the sequence completed.
    mutating func register(at now: Date = Date()) -> Bool {
        taps.append(now)
        taps.removeAll { now.timeIntervalSince($0) > window }
        if taps.count >= requiredTaps {
            taps.removeAll()
            return true
        }
        return false
    }
}
