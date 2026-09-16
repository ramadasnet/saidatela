# Chapperone iOS child app

Native child app for iPhone and iPad (iOS 16+) built on the Apple Screen Time API: `FamilyControls` (authorization + `FamilyActivityPicker`), `ManagedSettings` (shields, app removal / store / date restrictions) and `DeviceActivity` (schedules + usage thresholds). No MDM. The device <-> server protocol is documented in [`../docs/device-api.md`](../docs/device-api.md) (see its "iOS notes").

## Layout

```
ios/
├── project.yml                     XcodeGen project definition (the .xcodeproj is generated, not committed)
├── Config/                         Settings.xcconfig + Debug/Release.xcconfig -> Info.plist keys
├── Chapperone/                     App target
│   ├── App/                        Entry point, AppDelegate (FCM/APNs, BG tasks), AppModel (routing), AppServices
│   ├── Features/Onboarding/        Pairing (code / QR), permissions, NextDNS instructions, optional PIN
│   ├── Features/Home/              Child main screen, "Protection incomplete" screen
│   ├── Features/Blocked/           Blocked screen (5 taps -> PIN / code unlock form)
│   ├── Features/ParentArea/        PIN or code gate, app selections, permissions checklist, PIN, sync, NextDNS
│   ├── Services/                   Sync, protection, shields scheduling, location, network, NextDNS, push, BG refresh
│   └── Resources/                  Info.plist, GoogleService-Info.example.plist
├── ChapperoneMonitor/              DeviceActivityMonitor extension (intervals + usage thresholds)
├── ChapperoneShield/               ShieldConfiguration extension (shield look, reason text, buttons)
├── ChapperoneShieldAction/         ShieldAction extension ("Parent unlock" flag)
├── Shared/                         Code compiled into the app and every extension (Keychain, selections,
│                                   ShieldApplier, Enforcer, notifications, App Group ids, settings)
└── Packages/ChapperoneCore/        Pure Swift package: API client, models, PolicyEngine, planners, storage, PIN hashing
    └── Tests/ChapperoneCoreTests/  XCTest unit tests (runs on macOS)
```

## Building

1. Install [XcodeGen](https://github.com/yonaskolb/XcodeGen): `brew install xcodegen` (or download a release binary).
2. Copy your Firebase iOS config to `Chapperone/Resources/GoogleService-Info.plist` (see `GoogleService-Info.example.plist`). Without it the app runs but logs a warning and push notifications are disabled.
3. Set your team in `Config/Settings.xcconfig` (`CHAPPERONE_DEVELOPMENT_TEAM`) or pass it on the command line.
4. Generate and open the project:

```sh
cd ios
xcodegen generate
open Chapperone.xcodeproj
```

Command line build for the simulator (no signing):

```sh
xcodebuild -project Chapperone.xcodeproj -scheme Chapperone -destination 'generic/platform=iOS Simulator' build CODE_SIGNING_ALLOWED=NO
```

Unit tests of the core package (macOS host, no iOS frameworks needed):

```sh
cd ios/Packages/ChapperoneCore
swift build
swift test          # use DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer if `swift` points to the command line tools
```

Firebase is fetched with Swift Package Manager (`firebase-ios-sdk`, product `FirebaseMessaging`) the first time the project is resolved.

## Settings (no hard coded environment values)

Everything environment specific lives in `Config/Settings.xcconfig` and is exposed to the app as Info.plist keys read by `Shared/AppSettings.swift`:

| xcconfig / Info.plist key             | Default                            | Meaning                                                              |
| ------------------------------------- | ---------------------------------- | -------------------------------------------------------------------- |
| `CHAPPERONE_API_BASE_URL`             | `https://chapperone.app`           | Default server origin. The `api` param of the pairing QR overrides it. |
| `CHAPPERONE_PAIRING_SCHEME`           | `chapperone`                       | URL scheme of the QR payload (`chapperone://pair?code=…&api=…`).     |
| `CHAPPERONE_HEARTBEAT_ACTIVE_SECONDS` | `60`                               | Heartbeat interval while the app is in the foreground.               |
| `CHAPPERONE_HEARTBEAT_IDLE_SECONDS`   | `900`                              | Background refresh cadence (minimum heartbeat while idle).           |
| `CHAPPERONE_LOCATION_TIMEOUT_SECONDS` | `20`                               | Timeout of the one-shot location fix for `locate` commands.          |
| `CHAPPERONE_LOCATION_THROTTLE_SECONDS`| `600`                              | Minimum interval between opportunistic location reports.             |
| `CHAPPERONE_BG_REFRESH_TASK_ID`       | `net.ramadasnet.chapperone.refresh`| `BGAppRefreshTask` identifier.                                       |
| `CHAPPERONE_DEVELOPMENT_TEAM`         | empty                              | Apple team id for automatic signing.                                 |

Override per configuration in `Debug.xcconfig` / `Release.xcconfig` or on the command line: `xcodebuild … CHAPPERONE_API_BASE_URL='https:/$()/staging.example.com'` (the `$()` keeps `//` from being read as a comment).

## Bundle ids, App Group and entitlements

- App `net.ramadasnet.chapperone`, extensions `….monitor`, `….shield`, `….shieldaction`.
- App Group `group.net.ramadasnet.chapperone` shared by all targets. It holds the cached device state, the usage ledger, the app selections and the offline queues (`UserDefaults` suite) and doubles as the Keychain access group (device token, PIN hash).

Capabilities to enable on the App ID (developer portal) and request from Apple:

| Entitlement                                                        | Targets        | Notes                                                                                                                                                       |
| ------------------------------------------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `com.apple.developer.family-controls`                              | all            | Works in development builds right away. **Distribution (TestFlight / App Store) requires the Family Controls entitlement request** at developer.apple.com/contact/request/family-controls-distribution. |
| `com.apple.security.application-groups`                            | all            | `group.net.ramadasnet.chapperone`.                                                                                                                          |
| `keychain-access-groups`                                           | all            | Same id as the App Group.                                                                                                                                   |
| `aps-environment`                                                  | app            | Push (FCM over APNs). Upload the APNs key to Firebase. Use `development` for debug builds.                                                                  |
| `com.apple.developer.networking.wifi-info`                         | app            | Access Wi-Fi Information, needed for the SSID in `wifi_connected` events (also needs location permission).                                                  |
| `com.apple.developer.networking.networkextension` = `dns-settings` | app            | `NEDNSSettingsManager` for the NextDNS DoH profile. **Apple must grant this capability**; remove it from the entitlements until it is approved or signing fails. |
| Background Modes `fetch`, `remote-notification`                    | app (Info.plist)| Background refresh and silent push delivery hints.                                                                                                        |

## How enforcement works

- `ChapperoneCore.PolicyEngine` implements the precedence list of the device API and outputs a `ShieldPlan` in terms of *selection keys* (`blocked`, `allowAlways`, `counted`, `schedule(id)`). `Shared/ShieldApplier.swift` resolves the keys to the `FamilyActivitySelection`s the parent picked on the device and writes `shield.applications`, `shield.applicationCategories = .all(except:)`, `shield.webDomainCategories`, `appStore.maximumRating = 0` + `denyInAppPurchases`, `application.denyAppRemoval` and `dateAndTime.requireAutomaticDateAndTime` on a named `ManagedSettingsStore`.
- `Shared/Enforcer.swift` runs the engine against the App Group cache and is called from the app (foreground, timer, background refresh, push) and from the DeviceActivityMonitor extension (window start/end, usage thresholds, re-activation interval), so the device enforces offline and across midnight using the family `timezone`.
- Usage counting: `ActivityScheduler` registers a repeating 00:00-23:59 activity with three usage thresholds on the "counted" selection minus the always allowed apps: remaining - 15 min, remaining - 5 min and the remaining allowance itself (expressed as absolute usage so thresholds already exceeded fire immediately). Reaching a threshold raises the local `UsageLedger`; the Chapperone app also adds its own foreground time. `usedSecondsToday` in the heartbeat is this best effort estimate.
- Protection pauses: the offline PIN sets a `LocalProtectionOverride` (mandatory 10 / 60 min) and reports `POST /api/device/protection`; the online code calls `POST /api/device/deactivate` (optional 10 / 60 / 1440 min). A one-shot `chapperone.reactivate` activity plus the foreground timer and background refresh bring protection back and send `{active: true, method: "auto"}` (queued while offline).
- Any `401` clears the managed settings, stops monitoring, wipes token / PIN / state / selections and returns to pairing.

## Screen Time API limitations (by design of iOS)

- App identities are opaque tokens chosen **on the device** with `FamilyActivityPicker` (parent area). The server's `config.apps` and schedule `apps` lists are informational on iOS; the dashboard disables those pickers for iOS-only children.
- iOS cannot enumerate installed apps: `PUT /api/device/apps` is sent once after pairing (and daily) with an empty list.
- The Settings app cannot be blocked (`system.settingsBlocked` is reported as unsupported in the parent area). The App Store can only be hidden through the `maximumRating = 0` restriction.
- Usage is threshold based, not a live counter: the app never knows the exact seconds spent in other apps, only that the configured thresholds were crossed. Thresholds need the parent to pick which apps/categories count (`Apps that count as screen time`, ideally every category).
- Shields can be dismissed by the child ("OK") but the app stays blocked; the "Parent unlock" button only flags the in-app blocked screen.
- The Screen Time passcode of the device must be unknown to the child; with it Screen Time settings (and therefore the Chapperone authorization) can be changed. The app detects a revoked authorization on every sync and shows the persistent "Protection incomplete" screen + notification.
- VPN detection is a heuristic (a `utun`/`ipsec` interface in the network path); the VPN profile name is not readable, the interface name is reported. The NextDNS DoH profile is not a tunnel and never triggers `vpn_connected`.
- DNS profiles are never enabled automatically: the parent must select "Chapperone (NextDNS)" in Settings > General > VPN & Device Management > DNS once.

## TestFlight / App Review notes

- Request the **Family Controls (distribution)** entitlement early; it takes days to weeks and is required for any build distributed outside the development team.
- Request the **Network Extension: DNS Settings** capability; until granted, remove `dns-settings` from `Chapperone/Chapperone.entitlements`.
- Provide App Review with a test dashboard account, a pairing code and a deactivation code, and explain that the app is installed on the child's device with parental consent (Apple's Screen Time API guidelines, Kids Category rules do not apply because the app is operated by the parent).
- Camera, location (when in use + always), notifications and Family Controls usage descriptions are in `Chapperone/Resources/Info.plist`.
- Background refresh cadence is decided by iOS; heartbeats are best effort while idle. Silent pushes (`content-available`) are the reliable wake up path, so configure FCM to send data messages with `apns-priority: 5` and `content-available: 1`.
