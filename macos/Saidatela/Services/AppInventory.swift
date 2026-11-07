import AppKit
import Foundation
import SaidatelaCore

/// Lists the installed apps (bundle identifier, name, version) for `PUT /api/device/apps`, so guardians can set
/// app policies from the dashboard.
enum AppInventory {
    private static var roots: [URL] {
        let fileManager = FileManager.default
        var urls = [URL(fileURLWithPath: "/Applications"), URL(fileURLWithPath: "/System/Applications"), URL(fileURLWithPath: "/System/Applications/Utilities"), URL(fileURLWithPath: "/Applications/Utilities")]
        urls.append(fileManager.homeDirectoryForCurrentUser.appendingPathComponent("Applications"))
        return urls
    }

    /// Scans the application folders (one level deep plus app folders like "Microsoft Office").
    static func scan() -> [InstalledApp] {
        var apps: [String: InstalledApp] = [:]
        let fileManager = FileManager.default
        for root in roots {
            guard let entries = try? fileManager.contentsOfDirectory(at: root, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) else { continue }
            for entry in entries {
                if entry.pathExtension == "app" {
                    add(entry, to: &apps)
                } else if let nested = try? fileManager.contentsOfDirectory(at: entry, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) {
                    nested.filter { $0.pathExtension == "app" }.forEach { add($0, to: &apps) }
                }
            }
        }
        return apps.values.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    private static func add(_ url: URL, to apps: inout [String: InstalledApp]) {
        guard let bundle = Bundle(url: url), let id = bundle.bundleIdentifier, id != MacPolicy.ownBundle, !MacPolicy.exemptBundles.contains(id) else { return }
        let name = (bundle.localizedInfoDictionary?["CFBundleDisplayName"] ?? bundle.infoDictionary?["CFBundleDisplayName"] ?? bundle.infoDictionary?["CFBundleName"]) as? String
        let version = bundle.infoDictionary?["CFBundleShortVersionString"] as? String
        apps[id] = InstalledApp(appId: id, name: name ?? url.deletingPathExtension().lastPathComponent, version: version)
    }
}
