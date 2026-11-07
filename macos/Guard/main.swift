import Darwin
import Foundation
import SystemConfiguration

// Saidatela guard: a root LaunchDaemon registered by the app with `SMAppService.daemon`. Standard (child) accounts
// cannot unload it, so when the menu bar agent is quit or killed it is relaunched for the console user within a few
// seconds. It holds no credentials and never talks to the server: the agent reports its status in heartbeats.

let bundleIdentifier = "net.ramadasnet.saidatela"
let checkInterval: TimeInterval = 5
let relaunchCooldown: TimeInterval = 15

// The daemon runs from Saidatela.app/Contents/MacOS, next to the agent executable.
let executableURL = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
let agentURL = executableURL.deletingLastPathComponent().appendingPathComponent("Saidatela")
let appURL = executableURL.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

/// The user owning the login session (nil at the login window).
func consoleUser() -> (uid: uid_t, home: String)? {
    var uid: uid_t = 0
    guard let name = SCDynamicStoreCopyConsoleUser(nil, &uid, nil) as String?, name != "loginwindow", uid != 0 else { return nil }
    guard let entry = getpwuid(uid), let home = entry.pointee.pw_dir else { return nil }
    return (uid, String(cString: home))
}

/// Only accounts that paired the app are guarded: the agent keeps its preferences in the user's Library.
func isPaired(home: String) -> Bool {
    return FileManager.default.fileExists(atPath: "\(home)/Library/Preferences/\(bundleIdentifier).plist")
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

signal(SIGTERM, SIG_DFL)
var lastRelaunch = Date.distantPast
while true {
    if let user = consoleUser(), isPaired(home: user.home), !agentRunning(uid: user.uid), Date().timeIntervalSince(lastRelaunch) > relaunchCooldown {
        lastRelaunch = Date()
        relaunch(uid: user.uid)
    }
    Thread.sleep(forTimeInterval: checkInterval)
}
