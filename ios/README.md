# Saidatela iOS child app

Native child app for iPhone and iPad (iOS 16+) built on the Apple Screen Time API: `FamilyControls` (authorization + `FamilyActivityPicker`), `ManagedSettings` (shields, app removal / store / date restrictions) and `DeviceActivity` (schedules + usage thresholds). No MDM. The interface uses Liquid Glass on iOS 26 and falls back to translucent materials on iOS 16 to 18 (helpers in `Saidatela/Features/Glass.swift`). The device <-> server protocol is documented in [`../docs/device-api.md`](../docs/device-api.md) (see its "iOS notes").

## Layout

```
ios/
├── project.yml                     XcodeGen project definition (the .xcodeproj is generated, not committed)
├── Config/                         Settings.xcconfig + Debug/Release.xcconfig -> Info.plist keys
├── Saidatela/                     App target
│   ├── App/                        Entry point, AppDelegate (FCM/APNs, BG tasks), AppModel (routing), AppServices
│   ├── Features/Glass.swift        Liquid Glass helpers (cards, buttons, background) with pre iOS 26 fallbacks
│   ├── Features/Onboarding/        Pairing (code / QR), permissions, NextDNS instructions
│   ├── Features/Home/              Child main screen, "Protection incomplete" screen
│   ├── Features/Blocked/           Blocked screen ("Guardian area" -> guardian code form, polls time requests)
│   ├── Features/ParentArea/        Guardian code gate, app selections, permissions checklist, sync, NextDNS
│   ├── Services/                   Sync, protection, usage tracking, location, network, NextDNS, push, BG refresh
│   └── Resources/                  Info.plist, GoogleService-Info.example.plist
├── SaidatelaTests/                 Unit tests for app level logic (hosted by the app)
├── SaidatelaUITests/               UI tests of the app lifecycle (cold launch, background, pairing links)
├── SaidatelaMonitor/              DeviceActivityMonitor extension (intervals, usage thresholds, warnings)
├── SaidatelaShield/               ShieldConfiguration extension (shield look, reason text, buttons)
├── SaidatelaShieldAction/         ShieldAction extension (block / parent unlock flags)
├── Shared/                         Code compiled into the app and every extension (Keychain, selections,
│                                   ShieldApplier, Enforcer, ActivityScheduler, notifications, settings)
└── Packages/SaidatelaCore/        Pure Swift package: API client, models, PolicyEngine, planners, storage, guardian code (TOTP) verification
    └── Tests/SaidatelaCoreTests/  XCTest unit tests (runs on macOS)
```

## Building

1. Install Xcode 26.2 or later (the iOS 26 SDK is required for Liquid Glass, and Firebase 13 requires Xcode 26.2+).
2. Install [XcodeGen](https://github.com/yonaskolb/XcodeGen): `brew install xcodegen` (or download a release binary).
3. Copy your Firebase iOS config to `Saidatela/Resources/GoogleService-Info.plist` (see `GoogleService-Info.example.plist`). Without it the app runs but logs a warning and push notifications are disabled.
4. Set your team in `Config/Settings.xcconfig` (`SDT_DEVELOPMENT_TEAM`) or pass it on the command line.
5. Generate and open the project:

```sh
cd ios
xcodegen generate
open Saidatela.xcodeproj
```

Command line build for the simulator (no signing):

```sh
xcodebuild -project Saidatela.xcodeproj -scheme Saidatela -destination 'generic/platform=iOS Simulator' build CODE_SIGNING_ALLOWED=NO
```

Unit tests of the core package (macOS host, no iOS frameworks needed):

```sh
cd ios/Packages/SaidatelaCore
swift build
swift test          # use DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer if `swift` points to the command line tools
```

The test action of the `Saidatela` scheme runs everything on a simulator: `SaidatelaTests` (app level logic), the core
package tests and `SaidatelaUITests` (cold launch, background and pairing links)
(`xcodebuild test -scheme Saidatela -destination 'platform=iOS Simulator,name=iPhone 17 Pro'`).

The `iOS` GitHub workflow (`.github/workflows/ios.yml`) runs the same tests and an unsigned Release build for devices on
pushes to non-`master` branches that change non-Markdown files under `ios/**` or the workflow itself, or when triggered
manually (`workflow_dispatch`); `master` is omitted intentionally because PR branches are already built before merging.
A simulator can't show Screen Time at work, so check these on a real iPhone: the Family Controls authorization, shields
and their buttons, usage thresholds and interval callbacks, app removal and App Store restrictions, push notifications,
and the NextDNS profile.

Firebase is fetched with Swift Package Manager (`firebase-ios-sdk`, product `FirebaseMessaging`) the first time the project is resolved.

## Settings (no hard coded environment values)

Everything environment specific lives in `Config/Settings.xcconfig` and is exposed to the app as Info.plist keys read by `Shared/AppSettings.swift`:

| xcconfig / Info.plist key             | Default                            | Meaning                                                              |
| ------------------------------------- | ---------------------------------- | -------------------------------------------------------------------- |
| `SDT_API_BASE_URL`             | `https://saidatela.com`           | Default server origin. The `api` param of the pairing QR overrides it. |
| `SDT_PAIRING_SCHEME`           | `saidatela`                       | URL scheme of the QR payload (`saidatela://pair?code=…&api=…`).     |
| `SDT_HEARTBEAT_ACTIVE_SECONDS` | `60`                               | Heartbeat interval while the app is in the foreground.               |
| `SDT_HEARTBEAT_IDLE_SECONDS`   | `900`                              | Background refresh cadence (minimum heartbeat while idle).           |
| `SDT_LOCATION_TIMEOUT_SECONDS` | `20`                               | Timeout of the one-shot location fix for `locate` commands.          |
| `SDT_LOCATION_THROTTLE_SECONDS`| `600`                              | Minimum interval between opportunistic location reports.             |
| `SDT_BG_REFRESH_TASK_ID`       | `com.saidatela.app.refresh`| `BGAppRefreshTask` identifier.                                       |
| `SDT_APNS_ENVIRONMENT`         | `production` (`development` in Debug) | Value of the `aps-environment` entitlement (push over APNs).     |
| `SDT_DEVELOPMENT_TEAM`         | empty                              | Apple team id for automatic signing.                                 |

Override per configuration in `Debug.xcconfig` / `Release.xcconfig` or on the command line: `xcodebuild … SDT_API_BASE_URL='https:/$()/staging.example.com'` (the `$()` keeps `//` from being read as a comment).

## Translations

English is the development language (`options.developmentLanguage: en` in `project.yml`). The other languages are Brazilian Portuguese (`pt-BR`) and German (`de`). Each string uses its English source text as the key. Interpolated values become `%@` (String) or `%lld` (Int).

| Strings                                                        | Location                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| App UI (SwiftUI literals and `String(localized:)`)             | `Saidatela/Resources/<lang>.lproj/Localizable.strings`                                            |
| Permission prompts (Info.plist usage descriptions)             | `Saidatela/Resources/<lang>.lproj/InfoPlist.strings`                                              |
| Shield screen buttons                                          | `SaidatelaShield/<lang>.lproj/Localizable.strings`                                                |
| Shared texts (errors, durations, block reasons, notifications) | `Packages/SaidatelaCore/Sources/SaidatelaCore/Resources/<lang>.lproj/Localizable.strings(dict)`, looked up with `bundle: .module` |

`Shared/` is compiled into the app and every extension. Text that `Shared/` shows must therefore come from `SaidatelaCore`, whose resource bundle is embedded in each target. Plurals live in `Localizable.stringsdict`. Dates, times and weekdays use locale-aware formatters. The device API sends `Accept-Language` with the app language, and server error texts (`message`) come back already translated.

To add a language:

1. Copy each `en.lproj` folder listed above to `<lang>.lproj` and translate every value.
2. Add the code to `CFBundleLocalizations` in `Saidatela/Resources/Info.plist`, `SaidatelaShield/Info.plist` and `SaidatelaMonitor/Info.plist`.
3. Run `xcodegen generate`. It picks up the new folders and known regions.
4. Run `plutil -lint` on the files. Check that every language has the same keys and placeholders.

## Bundle ids, App Group and entitlements

- App `com.saidatela.app`, extensions `….monitor`, `….shield`, `….shieldaction`.
- App Group `group.com.saidatela.app` shared by all targets. It holds the cached device state, the usage ledger, the app selections and the offline queues (`UserDefaults` suite) and doubles as the Keychain access group (device token).

Capabilities to enable on the App ID (developer portal) and request from Apple:

| Entitlement                                                        | Targets        | Notes                                                                                                                                                       |
| ------------------------------------------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `com.apple.developer.family-controls`                              | all            | Works in development builds right away. **Distribution (TestFlight / App Store) requires the Family Controls entitlement request** at developer.apple.com/contact/request/family-controls-distribution. |
| `com.apple.security.application-groups`                            | all            | `group.com.saidatela.app`.                                                                                                                          |
| `keychain-access-groups`                                           | all            | Same id as the App Group.                                                                                                                                   |
| `aps-environment`                                                  | app            | Push (FCM over APNs). Upload the APNs key to Firebase. Value comes from `SDT_APNS_ENVIRONMENT` (`development` for Debug, `production` for Release). |
| `com.apple.developer.networking.wifi-info`                         | app            | Access Wi-Fi Information, needed for the SSID in `wifi_connected` events (also needs location permission).                                                  |
| `com.apple.developer.networking.networkextension` = `dns-settings` | app            | `NEDNSSettingsManager` for the NextDNS DoH profile. **Apple must grant this capability**; remove it from the entitlements until it is approved or signing fails. |
| Background Modes `fetch`, `remote-notification`                    | app (Info.plist)| Background refresh and silent push delivery hints.                                                                                                        |

## How enforcement works

- `SaidatelaCore.PolicyEngine` implements the precedence list of the device API and outputs a `ShieldPlan` in terms of *selection keys* (`blocked`, `allowAlways`, `counted`, `schedule(id)`). `Shared/ShieldApplier.swift` resolves the keys to the `FamilyActivitySelection`s the parent picked on the device and writes `shield.applications`, `shield.applicationCategories = .all(except:)`, `shield.webDomainCategories`, `appStore.maximumRating = 0` + `denyInAppPurchases`, `application.denyAppRemoval` and `dateAndTime.requireAutomaticDateAndTime` on a named `ManagedSettingsStore`.
- `Shared/Enforcer.swift` runs the engine against the App Group cache. `refreshPlan()` re-resolves shields, DeviceActivity thresholds and the 15/5 minute window alerts from the cached state and the family timezone. The app calls it on wake, sync, foreground refresh and the reactivation timer. The DeviceActivityMonitor extension calls it on interval start and end, interval warnings and reactivation, including `intervalDidStart` at midnight so yesterday's plan is not kept. A usage-threshold callback calls `recordThreshold`, which raises the counted ledger and applies shields, and does not re-register those thresholds.
- Usage counting has one definition: `usedSecondsToday` = DeviceActivity counted usage + the Saidatela app's own foreground time (`UsageLedger` keeps the two domains apart). `ActivityScheduler` registers a repeating 00:00-23:59 activity with usage thresholds on the "counted" selection minus the always allowed apps, expressed in the counted domain (`countedSeconds + remaining`, warnings at -15/-5 min) so time-up fires at the shared budget point; thresholds already reached are never registered (their warnings and the time-up shields are applied directly by the engine). Reaching a threshold raises the ledger and triggers a sync (from the monitor extension through `Shared/SyncBridge.swift`, a minimal heartbeat that adopts the returned state), so the cross-device budget stays fresh.
- Child notifications: allowance and window 15/5-minute warnings fire once per family day (`NotificationFlags`, shared with the monitor warning callbacks), extra time arrives with the `extra_time` command and is posted once per command id even when the ack is retried.
- Protection pauses: a guardian code (TOTP, verified offline against the `guardianCode` parameters of the cached state; the last accepted counter is stored so a code never works twice) sets a `LocalProtectionOverride` (mandatory 10 / 60 / 1440 min) and reports `POST /api/device/protection {active: false, method: "code", reactivateAfterMinutes}` (queued while offline). A one-shot `saidatela.reactivate` activity plus the foreground timer and background refresh bring protection back and send `{active: true, method: "auto"}` (queued while offline).
- Blocked screens: the system shield stands in for the block screen (its buttons are handled by the ShieldAction extension). "OK" records that a block was hit and posts a notification explaining why the app is blocked, "Guardian unlock" additionally requests the parent flow; on the next app open the in-app blocked screen is shown, where the visible "Guardian area" button reveals the guardian code form (already revealed after "Guardian unlock"). Extra-time requests from the time-up screen poll `GET /api/device/time-requests/current` until the parents decide.
- Rate limiting: a `429` with `Retry-After` is honored by a shared backoff gate in the `APIClient` — syncs, command acks and queue flushing all wait it out before hitting the network again.
- Any `401` clears the managed settings, stops monitoring, wipes token / state (including the last accepted guardian code counter) / selections and returns to pairing.

## Screen Time API limitations (by design of iOS)

- App identities are opaque tokens chosen **on the device** with `FamilyActivityPicker` (parent area). The server's `config.apps` and schedule `apps` lists are informational on iOS; the dashboard disables those pickers for iOS-only children.
- iOS cannot enumerate installed apps: `PUT /api/device/apps` is sent once after pairing (and daily) with an empty list.
- The Settings app cannot be blocked (`system.settingsBlocked` is reported as unsupported in the parent area). The App Store can only be hidden through the `maximumRating = 0` restriction.
- Usage is threshold based, not a live counter: the app never knows the exact seconds spent in other apps, only that the configured thresholds were crossed. Thresholds need the parent to pick which apps/categories count (`Apps that count as screen time`, ideally every category).
- Shields can be dismissed by the child ("OK") but the app stays blocked; the "Guardian unlock" button only flags the in-app blocked screen.
- The Screen Time passcode of the device must be unknown to the child; with it Screen Time settings (and therefore the Saidatela authorization) can be changed. The app detects a revoked authorization on every sync and shows the persistent "Protection incomplete" screen + notification.
- VPN detection is a heuristic (a `utun`/`ipsec` interface in the network path); the VPN profile name is not readable, the interface name is reported. The NextDNS DoH profile is not a tunnel and never triggers `vpn_connected`.
- DNS profiles are never enabled automatically: the parent must select "Saidatela (NextDNS)" in Settings > General > VPN & Device Management > DNS once.

## TestFlight / App Review notes

- Request the **Family Controls (distribution)** entitlement early; it takes days to weeks and is required for any build distributed outside the development team.
- Request the **Network Extension: DNS Settings** capability; until granted, remove `dns-settings` from `Saidatela/Saidatela.entitlements`.
- Provide App Review with a test dashboard account, a pairing code and a way to read guardian codes from the dashboard, and explain that the app is installed on the child's device with parental consent (Apple's Screen Time API guidelines, Kids Category rules do not apply because the app is operated by the parent).
- Camera, location (when in use + always), notifications and Family Controls usage descriptions are in `Saidatela/Resources/Info.plist`.
- Background refresh cadence is decided by iOS; heartbeats are best effort while idle. Silent pushes (`content-available`) are the reliable wake up path, so configure FCM to send data messages with `apns-priority: 5` and `content-available: 1`.
