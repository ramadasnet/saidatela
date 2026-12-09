# Saidatela macOS child app

Native Swift + SwiftUI menu bar app installed on the child's Mac. It pairs with the parents dashboard, enforces screen time, allowed hours, schedules and app policies described in [`docs/device-api.md`](../docs/device-api.md), and reports usage, location and timeline events to the server. The interface uses Liquid Glass on macOS 26 and falls back to translucent materials on macOS 14 and 15.

## Architecture

```text
macos/
├── project.yml                     XcodeGen project (the .xcodeproj is not committed)
├── Config/                         Settings / Debug / Release xcconfig (SDT_* build-time settings)
├── Guard/                          SaidatelaGuard root LaunchDaemon and its launchd plist
├── Saidatela/
│   ├── App/                        SwiftUI entry point, app delegate and AppModel (state + dependencies)
│   ├── Services/                   Sync, enforcement, policy, guardian codes, location, network, NextDNS, notifications
│   ├── Features/                   Pairing, setup, home, menu bar, blocked overlay, guardian area, glass helpers
│   └── Resources/                  Info.plist and en / pt-BR / de strings
└── SaidatelaTests/                 Unit tests of the macOS policy
```

The portable logic (API client, models, policy engine, allowance ledger, guardian codes, notifications planner) is the [`SaidatelaCore`](../ios/Packages/SaidatelaCore) Swift package shared with the iOS app.

- **Agent** (`Saidatela.app`, `LSUIElement`): runs in the child's session from a login item. Every second it checks the frontmost app, counts screen time while the child is active (not idle, locked or asleep) and closes blocked apps. Outside the allowed hours and during `block_all` schedules a full screen overlay covers every display and disables app switching, Force Quit and the Dock. When time is up the overlay offers time bonuses and extra-time requests.
- **Guard** (`SaidatelaGuard`, root LaunchDaemon registered with `SMAppService`): relaunches the agent within a few seconds when it is quit or killed, except while protection is paused; when the pause expires, it relaunches the agent. It is only active for accounts that paired the app, keeps a root-owned enrollment record per standard account so a child cannot stop the relaunch by removing their own preferences file, and never talks to the server.
- **Menu bar**: left-click shows the time-left popover; right-click offers **Open Saidatela** and **Quit Saidatela**. Quit is enabled only before pairing or while protection is paused.
- **Guardian area**: unlocked with the current guardian code (verified offline, replays rejected, 5 attempts then a 60 second lockout). Guardians pause the protection for 10 minutes, 1 hour or 24 hours, resume it, check permissions and sync.

## Requirements and limitations

- The child must use a **standard** macOS account. Administrator accounts are reported as `standard_account` and are not restricted, because an administrator can remove the app.
- A guardian approves the background guard once in System Settings > General > Login Items, and the NextDNS setting in System Settings > Network > Filters when NextDNS is configured.
- There is no push channel: configuration and commands arrive with the heartbeat (`SDT_HEARTBEAT_SECONDS`, 60 by default).
- While protection is paused, the guard reads the pause from the child's own preferences file, because it has no server access and no other trusted source. A child who can write that file and quit the agent can keep it stopped, and a parent's resume from the dashboard reaches the agent only once it runs again (at the latest when the pause ends). Closing both gaps needs a root-owned pause record set through a trusted channel.
- The app is not sandboxed (it must observe and close other apps) and is distributed with Developer ID. The `dns-settings` Network Extension entitlement must be enabled for the team.

## Building

Requires Xcode 26 (macOS 26 SDK) and [XcodeGen](https://github.com/yonaskolb/XcodeGen).

```bash
cd macos
xcodegen generate
xcodebuild -project Saidatela.xcodeproj -scheme Saidatela -destination 'platform=macOS' build
xcodebuild -project Saidatela.xcodeproj -scheme Saidatela -destination 'platform=macOS' test
```

Set `SDT_DEVELOPMENT_TEAM` in `Config/Settings.xcconfig` (or `make build SDT_DEVELOPMENT_TEAM=<team id>`) to sign. Without a team, `make build` / `make start` sign ad-hoc with `Saidatela/Saidatela.local.entitlements`, which leaves out the Network Extension entitlement (ad-hoc signatures cannot carry it), so NextDNS is unavailable in those builds. Override the server with `SDT_API_BASE_URL=https://staging.example.com`; a `saidatela://pair?code=...&api=...` link opened on the Mac pairs it with that server too.
