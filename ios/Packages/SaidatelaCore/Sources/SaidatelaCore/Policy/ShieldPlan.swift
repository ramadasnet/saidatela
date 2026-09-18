import Foundation

/// Identifies one of the app selections the parent picks on the device with `FamilyActivityPicker`.
/// The core never sees the opaque tokens, it only refers to the selections by key.
public enum SelectionKey: Hashable, Codable, Sendable, CustomStringConvertible {
    /// Apps with the `block` policy.
    case blocked
    /// Apps with the `allow_always` policy.
    case allowAlways
    /// Apps that count toward the screen time allowance (used for DeviceActivity thresholds).
    case counted
    /// Apps allowed by an `allow_only` schedule, mapped by schedule id from the state.
    case schedule(id: String)

    /// Stable storage key.
    public var storageKey: String {
        switch self {
        case .blocked: return "selection.blocked"
        case .allowAlways: return "selection.allowAlways"
        case .counted: return "selection.counted"
        case .schedule(let id): return "selection.schedule.\(id)"
        }
    }

    public var description: String {
        return storageKey
    }
}

/// Why the device or an app is blocked, shown on the shield and the in-app blocked screen.
public enum BlockReason: Hashable, Codable, Sendable {
    case timeUp
    case outsideAllowedHours
    case blockedByParents
    case schedule(name: String)
    /// Store blocked by the parents (`system.storeBlocked`).
    case storeBlocked

    /// Short title for the UI.
    public var title: String {
        switch self {
        case .timeUp: return "Time is up"
        case .outsideAllowedHours: return "Outside allowed hours"
        case .blockedByParents: return "App blocked by parents"
        case .schedule(let name): return name.isEmpty ? "Schedule active" : "Schedule: \(name)"
        case .storeBlocked: return "Store blocked by parents"
        }
    }

    /// Longer explanation for the UI.
    public var message: String {
        switch self {
        case .timeUp: return "Your screen time for today is used up."
        case .outsideAllowedHours: return "This device can only be used during the allowed hours."
        case .blockedByParents: return "Your parents blocked this app."
        case .schedule(let name): return name.isEmpty ? "A schedule set by your parents is active right now." : "The \"\(name)\" schedule is active right now."
        case .storeBlocked: return "Your parents blocked the App Store."
        }
    }
}

/// What must be shielded, expressed in terms of selection keys. `ShieldApplier` maps it to `ManagedSettingsStore`.
public struct ShieldPlan: Equatable, Sendable {
    /// Category wide shield.
    public enum Categories: Equatable, Sendable {
        /// No category shield.
        case none
        /// Every app and web category, except the apps of the listed selections.
        case all(except: [SelectionKey])
    }

    public var categories: Categories
    /// Selections whose apps are always shielded (in addition to `categories`).
    public var applications: [SelectionKey]
    /// Reason for the category wide shield, nil when only specific selections are shielded.
    public var reason: BlockReason?
    /// Block the App Store (`appStore.maximumRating = 0`, `denyInAppPurchases`).
    public var storeBlocked: Bool
    /// Tamper protection: prevent app removal and manual date changes while protection is active.
    public var tamperProtection: Bool

    // MARK: - Init

    public init(categories: Categories = .none, applications: [SelectionKey] = [], reason: BlockReason? = nil, storeBlocked: Bool = false, tamperProtection: Bool = true) {
        self.categories = categories
        self.applications = applications
        self.reason = reason
        self.storeBlocked = storeBlocked
        self.tamperProtection = tamperProtection
    }

    /// Plan that enforces nothing (protection disabled or unpaired).
    public static let clear = ShieldPlan(categories: .none, applications: [], reason: nil, storeBlocked: false, tamperProtection: false)

    /// True when the whole device is blocked (category wide shield).
    public var blocksEverything: Bool {
        if case .all = categories { return true }
        return false
    }

    /// Selections that are exempt from the category wide shield.
    public var exemptSelections: [SelectionKey] {
        if case .all(let except) = categories { return except }
        return []
    }
}
