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
    /// The guardians blocked the whole device by hand (`forceBlocked`).
    case manualBlock

    /// Short title for the UI.
    public var title: String {
        switch self {
        case .timeUp: return String(localized: "Time is up", bundle: .module)
        case .outsideAllowedHours: return String(localized: "Outside allowed hours", bundle: .module)
        case .blockedByParents: return String(localized: "App blocked by guardians", bundle: .module)
        case .schedule(let name): return name.isEmpty ? String(localized: "Schedule active", bundle: .module) : String(localized: "Schedule: \(name)", bundle: .module)
        case .storeBlocked: return String(localized: "Store blocked by guardians", bundle: .module)
        case .manualBlock: return String(localized: "Device blocked by guardians", bundle: .module)
        }
    }

    /// Longer explanation for the UI.
    public var message: String {
        switch self {
        case .timeUp: return String(localized: "Your screen time for today is used up.", bundle: .module)
        case .outsideAllowedHours: return String(localized: "This device can only be used during the allowed hours.", bundle: .module)
        case .blockedByParents: return String(localized: "Your guardians blocked this app.", bundle: .module)
        case .schedule(let name): return name.isEmpty ? String(localized: "A schedule set by your guardians is active right now.", bundle: .module) : String(localized: "The \"\(name)\" schedule is active right now.", bundle: .module)
        case .storeBlocked: return String(localized: "Your guardians blocked the App Store.", bundle: .module)
        case .manualBlock: return String(localized: "Your guardians blocked this device for now.", bundle: .module)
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
        case allExceptIntersection([SelectionKey])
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
        return categories != .none
    }

    /// Selections that are exempt from the category wide shield.
    public var exemptSelections: [SelectionKey] {
        switch categories {
        case .all(let except), .allExceptIntersection(let except): return except
        case .none: return []
        }
    }
}
