import Darwin
import Foundation
import SaidatelaCore
import ServiceManagement
import SystemConfiguration

// Saidatela guard: a root LaunchDaemon registered by the app with `SMAppService.daemon`. Standard (child) accounts
// cannot unload it, so when the menu bar agent is quit or killed it is relaunched for the console user within a few
// seconds. It holds no credentials and never talks to the server: the agent reports its status in heartbeats.

let bundleIdentifier = "net.ramadasnet.saidatela"
let checkInterval: TimeInterval = 5
let relaunchCooldown: TimeInterval = 15

// The enrollment record of one console user: the daemon (running as root) notes the user in a directory only the
// daemon writes, so deleting the user's own preferences file cannot stop the agent from being relaunched. Records
// exist for as long as the daemon does: launchd terminates it when the service is unregistered, uninstalled or the
// app bundles removal brings it down, and the records are then cleaned up.
let enrollmentDirectory = "/Library/Application Support/Saidatela"

// The daemon runs from Saidatela.app/Contents/MacOS, next to the agent executable.
let executableURL = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
let agentURL = executableURL.deletingLastPathComponent().appendingPathComponent("Saidatela")
let appURL = executableURL.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

/// The user owning the login session (nil at the login window).
func consoleUser() -> (uid: uid_t, name: String, gid: gid_t, home: String)? {
    var uid: uid_t = 0
    guard let name = SCDynamicStoreCopyConsoleUser(nil, &uid, nil) as String?, name != "loginwindow", uid != 0 else { return nil }
    guard let user = getpwuid(uid), let home = user.pointee.pw_dir else { return nil }
    return (uid, name, user.pointee.pw_gid, String(cString: home))
}

/// Whether the enrollment record of the user exists in the directory only the daemon can write.
func isEnrolled(uid: uid_t) -> Bool {
    return FileManager.default.fileExists(atPath: "\(enrollmentDirectory)/enrolled-\(uid)")
}

/// Whether the user's preferences file ever appeared in the home: the agent creates it with the first heartbeat.
func isPaired(home: String) -> Bool {
    return FileManager.default.fileExists(atPath: "\(home)/Library/Preferences/\(bundleIdentifier).plist")
}

/// Keep an intentionally quit agent stopped during a pause, but relaunch it as soon as protection resumes.
func protectionPaused(home: String) -> Bool {
    let url = URL(fileURLWithPath: "\(home)/Library/Preferences/\(bundleIdentifier).plist")
    guard FileManager.default.fileExists(atPath: url.path) else { return false }
    do {
        let data = try Data(contentsOf: url)
        guard let preferences = try PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any] else {
            NSLog("Saidatela guard could not read the preferences dictionary")
            return false
        }
        return try MacLifecycle.protectionPaused(preferences: preferences)
    } catch {
        NSLog("Saidatela guard could not read protection: %@", error.localizedDescription)
        return false
    }
}

/// Whether the user belongs to the `admin` group: administrators are not restricted and can remove the app anyway.
func isAdministrator(name: String, gid: gid_t) -> Bool {
    guard let group = getgrnam("admin") else { return false }
    let adminId = group.pointee.gr_gid
    var count: Int32 = 64
    var groups = [Int32](repeating: 0, count: Int(count))
    guard getgrouplist(name, Int32(bitPattern: gid), &groups, &count) != -1 else { return false }
    return groups.prefix(Int(count)).contains(Int32(bitPattern: adminId))
}

/// Notes the user where the child cannot remove the record (enrollment happens on the first heartbeat of a paired
/// standard account; administrators keep the preferences file as their only signal).
func enroll(uid: uid_t) {
    let manager = FileManager.default
    do {
        if !manager.fileExists(atPath: enrollmentDirectory) {
            try manager.createDirectory(atPath: enrollmentDirectory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o755])
        }
        if manager.createFile(atPath: "\(enrollmentDirectory)/enrolled-\(uid)", contents: Data(), attributes: [.posixPermissions: 0o644]) {
            NSLog("Saidatela guard enrolled uid %d", uid)
        } else {
            NSLog("Saidatela guard could not enroll uid %d", uid)
        }
    } catch {
        NSLog("Saidatela guard could not write the enrollment record: %@", error.localizedDescription)
    }
}

/// Removes the enrollment records, called when the service goes away (unregister, uninstall or handshake removal
/// while launchd terminates the daemon).
func clearEnrollments() {
    try? FileManager.default.removeItem(atPath: enrollmentDirectory)
}

/// Whether the agent executable is running for the given user.
func agentRunning(uid: uid_t) -> Bool {
    let count = proc_listallpids(nil, 0)
    guard count > 0 else { return false }
    var pids = [pid_t](repeating: 0, count: Int(count) * 2)
    let filled = proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size))
    guard filled > 0 else { return false }
    var path = [CChar](repeating: 0, count: Int(MAXPATHLEN) * 4)
    for pid in pids.prefix(Int(filled)) where pid > 0 {
        var info = proc_bsdshortinfo()
        let size = Int32(MemoryLayout<proc_bsdshortinfo>.size)
        guard proc_pidinfo(pid, PROC_PIDT_SHORTBSDINFO, 0, &info, size) == size, info.pbsi_uid == uid else { continue }
        guard proc_pidpath(pid, &path, UInt32(path.count)) > 0 else { continue }
        if URL(fileURLWithPath: String(cString: path)).resolvingSymlinksInPath().path == agentURL.path { return true }
    }
    return false
}

/// Starts the agent in the user's GUI session without stealing focus.
func relaunch(uid: uid_t) {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/bin/launchctl")
    process.arguments = ["asuser", String(uid), "/usr/bin/open", "-g", "-j", appURL.path, "--args", "--relaunched"]
    do {
        try process.run()
        process.waitUntilExit()
        NSLog("Saidatela guard relaunched the agent for uid %d", uid)
    } catch {
        NSLog("Saidatela guard could not relaunch the agent: %@", error.localizedDescription)
    }
}

// Clean the records when launchd terminates the daemon: the process exits and a later setup starts without records.
signal(SIGTERM, SIG_IGN)
let termSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: DispatchQueue.global())
termSource.setEventHandler {
    clearEnrollments()
    exit(0)
}
termSource.resume()

var lastRelaunch = Date.distantPast
while true {
    // With SMAppService the launchd plist stays inside the app bundle (Contents/Library/LaunchDaemons), so there is
    // no copy in /Library/LaunchDaemons to check; a registration without a plist in the app means the service was
    // removed from disk without launchd noticing, and the records start over on the next install.
    if SMAppService.daemon(plistName: "\(bundleIdentifier).guard.plist").status == .notFound {
        clearEnrollments()
        break
    }
    if let user = consoleUser() {
        // The enrollment record decides once it exists; until then the preferences file is the signal and a
        // standard account gets enrolled at its first heartbeat.
        var guarded = isEnrolled(uid: user.uid)
        if !guarded && isPaired(home: user.home) {
            if !isAdministrator(name: user.name, gid: user.gid) {
                enroll(uid: user.uid)
            }
            guarded = true
        }
        if guarded, !agentRunning(uid: user.uid), !protectionPaused(home: user.home), Date().timeIntervalSince(lastRelaunch) > relaunchCooldown {
            lastRelaunch = Date()
            relaunch(uid: user.uid)
        }
    }
    Thread.sleep(forTimeInterval: checkInterval)
}
