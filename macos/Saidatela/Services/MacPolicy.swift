import Foundation
import SaidatelaCore

/// Why the Mac or an app is blocked. Extends the core reasons with the macOS only settings block.
enum MacBlockReason: Hashable, Sendable {
    case core(BlockReason)
    case settingsBlocked

    var title: String {
        switch self {
        case .core(let reason): return reason.title
        case .settingsBlocked: return String(localized: "Settings blocked by guardians")
        }
    }

    var message: String {
        switch self {
        case .core(let reason): return reason.message
        case .settingsBlocked: return String(localized: "Your guardians blocked system settings and tools on this Mac.")
        }
    }

    /// Only an exhausted allowance offers time bonuses and extra-time requests.
    var isTimeUp: Bool {
        return self == .core(.timeUp)
    }
}

/// Outcome for the frontmost app.
enum AppDecision: Equatable, Sendable {
    case allow(countsUsage: Bool)
    case block(MacBlockReason)
}

/// macOS side of the enforcement precedence documented in docs/device-api.md. `PolicyEngine` resolves the day
/// (protection, window, allowance, schedules); this maps it onto app bundle identifiers like the Windows engine
/// does with executable names. The app IDs reported to the server are bundle identifiers.
enum MacPolicy {
    static let ownBundle = "com.saidatela.app"

    /// System Settings and the tools that can stop or remove the protection.
    static let settingsBundles: Set<String> = [
        "com.apple.systempreferences", "com.apple.Settings", "com.apple.ActivityMonitor", "com.apple.Terminal", "com.apple.ScriptEditor2", "com.apple.Automator", "com.apple.DirectoryUtility"
    ]

    static let storeBundles: Set<String> = ["com.apple.AppStore"]

    /// Parts of the system the child always needs: login and lock screens, password prompts, Finder, the Dock.
    static let exemptBundles: Set<String> = [
        "com.apple.finder", "com.apple.loginwindow", "com.apple.dock", "com.apple.SecurityAgent", "com.apple.ScreenSaver.Engine", "com.apple.systemuiserver", "com.apple.controlcenter", "com.apple.notificationcenterui",
        "com.apple.Spotlight", "com.apple.UserNotificationCenter", "com.apple.coreservices.uiagent", "com.apple.WindowManager", "com.apple.accessibility.universalAccessAuthWarn", "com.apple.CoreLocationAgent"
    ]

    /// Whether the policy applies at all.
    static func isEnforcing(state: DeviceState, decision: PolicyDecision) -> Bool {
        return state.restricted && decision.protection.active
    }

    /// Device wide block (full screen overlay): a manual block by the guardians, outside the allowed hours or
    /// during a `block_all` schedule. The manual block lifts offline once `forceBlockedUntil` passes.
    static func deviceBlock(state: DeviceState, decision: PolicyDecision) -> MacBlockReason? {
        guard isEnforcing(state: state, decision: decision) else { return nil }
        if decision.forceBlocked { return .core(.manualBlock) }
        if !decision.insideWindow { return .core(.outsideAllowedHours) }
        if let schedule = decision.activeSchedule, schedule.action == .blockAll { return .core(.schedule(name: schedule.name)) }
        return nil
    }

    /// Decision for one app. `decision.activeSchedule` is already empty while `allowAllAppsUntil` is in the future.
    static func evaluate(appId: String, state: DeviceState, decision: PolicyDecision, now: Date) -> AppDecision {
        let policy = state.config.apps.first { $0.appId == appId }?.policy
        let allowAlways = policy == .allowAlways
        if appId == ownBundle || exemptBundles.contains(appId) { return .allow(countsUsage: false) }
        guard isEnforcing(state: state, decision: decision) else { return .allow(countsUsage: !allowAlways) }
        if let reason = deviceBlock(state: state, decision: decision) { return .block(reason) }
        let allowAll = state.allowAllAppsUntil.map { $0 > now } ?? false
        if !allowAll && policy == .block { return .block(.core(.blockedByParents)) }
        if let schedule = decision.activeSchedule, schedule.action == .allowOnly, !schedule.apps.contains(appId) { return .block(.core(.schedule(name: schedule.name))) }
        // An allow-all window does not lift the Settings block (the server contract keeps System Settings, Terminal
        // and Activity Monitor out of reach during a temporary allowance).
        if state.config.system.settingsBlocked && settingsBundles.contains(appId) { return .block(.settingsBlocked) }
        if !allowAll && state.config.system.storeBlocked && storeBundles.contains(appId) { return .block(.core(.storeBlocked)) }
        if !allowAlways && decision.allowanceExhausted { return .block(.core(.timeUp)) }
        return .allow(countsUsage: !allowAlways)
    }
}
