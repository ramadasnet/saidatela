# Saidatela Android child app

Kotlin + Jetpack Compose (Material 3) app installed on the child's Android phone or tablet. It pairs with the parents dashboard, enforces the screen time, time of day windows, schedules and app policies described in [`docs/device-api.md`](../docs/device-api.md), and reports usage, location and timeline events to the server.

## Architecture

```
app/src/main/kotlin/com/saidatela/app/
├── SaidatelaApp.kt        Application: builds AppGraph, resumes protection when paired
├── AppGraph.kt             Manual dependency graph (service locator)
├── data/
│   ├── api/                OkHttp + kotlinx.serialization client for the device API
│   ├── model/              State and request/response models (mirror docs/device-api.md)
│   └── store/              DataStore (state, usage, queues, guardian code counter) and EncryptedSharedPreferences (token)
├── domain/                 Pure, unit tested logic: PolicyEngine, TimeRules, AllowanceCalculator, UsageTracker, GuardianCode
├── dns/                    IPv4/UDP DNS packet parser, checksums and the DoH client
├── service/                MonitorService, AppAccessibilityService, DnsVpnService, FCM service, receivers, enforcement glue
├── sync/                   SyncManager (heartbeats, commands, apps), ProtectionManager, EventReporter, PairingManager, Unlinker
├── system/                 Android facades: permissions, notifications, network, location, alarms, app inventory
├── ui/                     Compose screens (pairing, QR scanner, permissions, home, guardian area, blocked)
└── work/                   WorkManager workers (idle heartbeat, daily app inventory)
```

Enforcement approach: **Device Admin + AccessibilityService + UsageStatsManager + local VpnService for DNS**. There is no Device Owner / managed provisioning, so the app can be installed on an already set up device (see limitations below).

## Building

Requirements:

- JDK 17 (required by Android Gradle Plugin 9.5 / Gradle 9.9).
- Android SDK with platform 37.2 (the app compiles against API 37.2 and targets API 36, as Google Play requires) and the build tools AGP requires (`ANDROID_HOME` or `local.properties` with `sdk.dir=...`).
- Gradle is provided by the wrapper (`./gradlew`); no global install is needed.

```bash
cd android
./gradlew :app:assembleDebug        # debug APK in app/build/outputs/apk/debug/
./gradlew :app:testDebugUnitTest    # JVM unit tests (PolicyEngine, TimeRules, DNS packets...)
./gradlew :app:assembleRelease      # release APK, needs a signing configuration
./gradlew :app:bundleRelease        # release AAB for Google Play, needs a signing configuration
```

The version catalog lives in `gradle/libs.versions.toml` (Kotlin 2.5, Compose BOM, kotlinx.serialization, OkHttp, WorkManager, CameraX, ML Kit, Firebase BOM, Play Services location).

### Environment values (`gradle.properties`)

No environment specific value is hard-coded. Everything comes from `gradle.properties` and can be overridden with an environment variable of the same name at build time (for CI). They end up as `BuildConfig` fields.

| Property                       | Default                  | Purpose                                                                                                                     |
| ------------------------------ | ------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `SDT_API_BASE_URL`             | `http://10.0.2.2:3010`   | Default server origin (emulator -> host). Overridden at runtime by the `api` query parameter of the pairing QR / deep link. |
| `SDT_PAIR_SCHEME`              | `saidatela`              | Deep link scheme registered for `<scheme>://pair?code=...&api=...`.                                                         |
| `SDT_HEARTBEAT_ACTIVE_SECONDS` | `60`                     | Heartbeat interval while the screen is on.                                                                                  |
| `SDT_HEARTBEAT_IDLE_MINUTES`   | `15`                     | WorkManager heartbeat interval while idle (minimum 15).                                                                     |
| `SDT_APPS_SYNC_HOURS`          | `24`                     | Installed apps inventory interval.                                                                                          |
| `SDT_LOCATION_TIMEOUT_SECONDS` | `30`                     | Timeout for a fresh location fix.                                                                                           |
| `SDT_DNS_TUN_ADDRESS`          | `10.111.222.1`           | Address of the local DNS tunnel interface.                                                                                  |
| `SDT_DNS_FAKE_SERVER`          | `10.111.222.3`           | Fake DNS server advertised to the system and routed into the tunnel.                                                        |
| `SDT_DOH_BASE_URL`             | `https://dns.nextdns.io` | DoH endpoint base; the NextDNS configuration code is appended.                                                              |

Plain HTTP (cleartext) is allowed in debug builds only (`app/src/debug/AndroidManifest.xml`), so the debug app can reach the local dev server. Release builds need an `https://` origin.

Example for a production build:

```bash
SDT_API_BASE_URL=https://saidatela.com ./gradlew :app:assembleRelease :app:bundleRelease
```

Release builds are signed with the shared Ramadas.net key. Point `SDT_RELEASE_PROPERTIES` (environment or gradle properties, for example in `~/.gradle/gradle.properties`) at its keystore properties file, which holds `storeFile`, `storePassword`, `keyAlias` and `keyPassword`. Without it, the individual `SDT_RELEASE_STORE_FILE`, `SDT_RELEASE_STORE_PASSWORD`, `SDT_RELEASE_KEY_ALIAS` and `SDT_RELEASE_KEY_PASSWORD` values are used; with neither, the release APK and AAB are unsigned. A set `SDT_RELEASE_PROPERTIES` whose file can't be read fails release builds only (debug builds and unit tests still run), and `make release` (`-PSDT_RELEASE_REQUIRE_SIGNING=true`) also refuses to build an unsigned release. The keystore lives outside the repository and must never be committed or lost: every update has to be signed with the same key. APKs signed with the previous Saidatela key can't be updated in place: uninstall the old app and install the new APK. `make release` builds the signed production APK into `dist/saidatela-android.apk` (for `https://downloads.saidatela.com/`) and the signed App Bundle into `dist/saidatela-android.aab` (for Google Play, where the signing key is the upload key).

### Versioning

The version comes from the HEAD commit (`app/build.gradle.kts`), so rebuilding a commit gives the same version: `versionCode` is the number of commits on master's main line (`git rev-list --count --first-parent HEAD`) and `versionName` is `<major>.<YY>.<WWD>` from the HEAD commit date (ISO week-based year, ISO week, weekday). Every Play upload needs a higher `versionCode`, so upload builds from a new master commit. After a successful open-testing upload, the Play workflow tags that commit `android-v<versionName>-<versionCode>`.

### Google Play Store

`make bundle` builds only the signed Android App Bundle for the Play Store into `dist/saidatela-android.aab`, pointing at `https://saidatela.com`, with the same signing settings and checks as `make release`. It does not upload. Play rejects bundles signed with any key other than the upload key registered in Play Console (Play App Signing re-signs the delivered APKs). Play requires the target SDK of the latest major Android release (currently 36) and 16 KB page aligned native libraries.

Pushes to `master` that change `android/**` or [`.github/workflows/publish.yml`](../.github/workflows/publish.yml) run that workflow. It runs `:app:testDebugUnitTest`, builds a signed App Bundle with `SDT_API_BASE_URL=https://saidatela.com`, and uploads it to the open testing track for `com.saidatela.app`. The Play API track name is `beta`. A version tag is created only after that upload succeeds. Tag pushes do not publish. Pull requests run the unit tests and do not upload.

`workflow_dispatch` on `master` can publish to `internal`, `alpha`, `beta` or `production` and defaults to `beta`. Only a `beta` upload is tagged. A manual run publishes when the tag is missing; if the tag points at another commit, the run fails before uploading. Each `versionCode` can be uploaded to Play only once, so a manual run on a commit Play already has (for example one that is already tagged, or a second manual upload of the same commit to another track) fails at the upload and leaves any existing tag in place. Only `master` can publish. Publishes share one queue (`play-publish`) so two master pushes cannot upload the same `versionCode`.

The tag is `android-v<versionName>-<versionCode>` (for example `android-v0.26.512-122`). The `android-v` prefix does not match the web Release workflow's `v*` tags, so an Android tag does not redeploy the web app or the Docker images. `versionCode` on current master is already above the open-testing build 121; each new master commit raises it.

The workflow uses JDK 17 and [Gradle Play Publisher](https://github.com/Triple-T/gradle-play-publisher) 4.1.2, which supports this project's Android Gradle Plugin 9.5 and Gradle 9.9. Its `resolutionStrategy` is `FAIL`: the bundle is always uploaded with the git `versionCode`, so the tag always names the code Play received, and an upload whose `versionCode` Play has already used fails instead of being bumped to the next free one. To publish again, push a new master commit.

Repository secrets (Settings > Secrets and variables > Actions). The workflow writes them under `$RUNNER_TEMP` and does not print them:

| Secret                          | Purpose                                                                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SDT_UPLOAD_KEYSTORE_BASE64`    | Base64-encoded JKS upload keystore. The key alias is `upload`.                                                                                      |
| `SDT_UPLOAD_STORE_PASSWORD`     | Keystore password.                                                                                                                                   |
| `SDT_UPLOAD_KEY_PASSWORD`       | Key password for alias `upload`.                                                                                                                     |
| `SDT_PLAY_SERVICE_ACCOUNT_JSON` | Play Console service account JSON with permission to upload `com.saidatela.app`.                                                                    |
| `SDT_GOOGLE_SERVICES_JSON`      | Firebase `google-services.json` for `com.saidatela.app`. Not set yet. Publishing fails when it is missing, so a build without push notifications is never uploaded. |

### `google-services.json` (Firebase Cloud Messaging)

Push notifications use FCM. Download `google-services.json` for the Android app `com.saidatela.app` from the Firebase console and place it at `app/google-services.json` (gitignored). `app/google-services.example.json` shows the expected shape. For Play publishing, store that same file as the `SDT_GOOGLE_SERVICES_JSON` repository secret. The publish workflow links it into `app/google-services.json` and refuses to upload without it.

The Google services Gradle plugin is applied **only when the file exists**, so the project builds without it; in that case Firebase is not initialised, the app reports no push token and relies on the periodic heartbeats only. Local `make release` and `make bundle` still allow that. The Play upload passes `-PSDT_RELEASE_REQUIRE_GOOGLE_SERVICES=true`, which fails the release build when the file is missing.

## Translations

English is the source language; Brazilian Portuguese (`pt-BR`) and German (`de`) are translated. Every user-visible text lives in `app/src/main/res/values/strings.xml` (English) with the same keys in `values-pt-rBR/` and `values-de/`. Kotlin code uses `stringResource(...)` / `context.getString(...)`, counts use `<plurals>`, and times are formatted with the device locale. Log messages and values sent to the server stay in English.

On Android 13+ users can pick the app language in the system settings (per-app language, `res/xml/locales_config.xml`). API calls send the current locale as `Accept-Language`, so server error messages come back translated.

To add a language (for example French):

1. Copy `values/strings.xml` to `values-fr/strings.xml` (region-specific: `values-fr-rCA/`) and translate every string, keeping the format arguments (`%1$s`, `%1$d`) and the plural quantities required by that language. Do not copy `translatable="false"` strings.
2. Add `<locale android:name="fr" />` to `res/xml/locales_config.xml`.
3. Add `"fr"` to `androidResources.localeFilters` in `app/build.gradle.kts`.
4. Run `./gradlew :app:lintDebug` and check that there are no `MissingTranslation` or `MissingQuantity` issues.

## Runtime behaviour

- **Pairing**: 10 character code typed (auto uppercase) or scanned from the dashboard QR (`saidatela://pair?code=...&api=...`). `POST /api/device/pair`, token stored in EncryptedSharedPreferences, state stored in DataStore.
- **Permissions walkthrough**: usage access, accessibility service, display over other apps, device admin, notifications, location + background location, ignore battery optimizations, VPN consent (only when NextDNS is enabled). Required ones must be granted to continue. Each Grant tap authorizes the matching system flow until Android returns its result, even while a policy blocks Settings. With accessibility enabled, the guard still blocks tampering such as opening Saidatela's App info or deactivating device admin. Finishing the walkthrough uploads a full app inventory.
- **Guardian codes**: the parent reads a time based code (TOTP, HMAC-SHA256, 8 digits, new every minute) from the dashboard. The app verifies it offline with the `guardianCode` parameters of the device state (`domain/GuardianCode.kt`) and stores the last accepted counter so a code works only once.
- **State sync**: heartbeat every 60 s while the screen is on (`MonitorService`), every 15 min while idle (WorkManager), immediately on FCM data messages and when the app opens. Commands are executed and acknowledged; the last state is persisted so enforcement works offline using the family `timezone`.
- **Low battery**: below 10% on battery power, routine heartbeats and automatic location updates use 1.5× their normal intervals (90 s active, 22.5 min idle, and a 7.5 min minimum for automatic location by default). Normal timing returns at 10% or when connected to power. Push, requested location, and local enforcement are unchanged.
- **Usage counting**: seconds of screen-on foreground use, excluding `allow_always` apps, Saidatela, the launcher and system UI. Resets at family midnight, sent as a running total (`usedSecondsToday`).
- **Enforcement**: the accessibility service reports the foreground package, the pure `PolicyEngine` applies the precedence list of `docs/device-api.md`, blocked apps are sent home (`GLOBAL_ACTION_HOME`) and `BlockedActivity` covers the screen. Without the accessibility service the monitor falls back to `UsageStatsManager` polling (slower, no home action).
- **Blocked screen**: reason text and a "Guardian area" button revealing the guardian code form. A valid code pauses protection for 10 min / 1 h / 24 h (10 min by default), reported with `POST /api/device/protection` (`method: "code"`, queued while offline). Reactivation uses `AlarmManager` (exact when allowed) and works offline.
- **Guardian area**: the home "Guardian area" button asks for a guardian code and the pause duration, then opens the guardian area; leaving it resumes protection.
- **Child notifications**: allowance < 15 / < 5 min, device locks in < 15 / < 5 min, extra time granted; each once per family day. Opening a blocked app also posts a "<App> was blocked" notification with the reason. A persistent low priority notification belongs to the foreground service.
- **Timeline events**: `wifi_connected` (only when the SSID changes), `vpn_connected` (third party VPNs only), queued offline and flushed with exponential backoff. `app_installed` is derived server side from `PUT /api/device/apps`.
- **Installed apps**: every app with a launcher entry (preinstalled ones included) plus Settings and the stores, without Saidatela and the home launchers. Uploaded after pairing, once the permissions walkthrough is finished, on package added / removed / fully removed, and daily.
- **Unlink**: any `401` wipes token, state (guardian code parameters and last accepted counter included) and queues, stops the services and the DNS tunnel and returns to pairing.

## Permissions rationale

| Permission / special access                           | Why                                                                                                                                                        |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PACKAGE_USAGE_STATS` (usage access)                  | Count screen time and detect the foreground app when the accessibility service is off.                                                                     |
| Accessibility service                                 | Real time foreground app detection, closing blocked apps, guarding the Settings screens that could disable Saidatela. No content is stored or transmitted. |
| `SYSTEM_ALERT_WINDOW`                                 | Show the blocked screen on top of other apps from the background.                                                                                          |
| Device admin (`BIND_DEVICE_ADMIN`)                    | Warn on deactivation and report tampering; makes uninstalling harder.                                                                                      |
| `POST_NOTIFICATIONS`                                  | Screen time reminders, extra time, protection alerts.                                                                                                      |
| `ACCESS_FINE_LOCATION` + `ACCESS_BACKGROUND_LOCATION` | Answer the parent's `locate` command even when the app is not open; also needed to read the Wi-Fi SSID.                                                    |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`                | Keep the monitor service and heartbeats reliable.                                                                                                          |
| `FOREGROUND_SERVICE(_SPECIAL_USE)`                    | The monitor service runs as a foreground service (special use subtype: parental control).                                                                  |
| `SCHEDULE_EXACT_ALARM`                                | Re-enable protection exactly at `reactivateAt`, offline. Falls back to inexact alarms.                                                                     |
| `QUERY_ALL_PACKAGES`                                  | Build the installed apps inventory for the dashboard (parental control apps qualify).                                                                      |
| `BIND_VPN_SERVICE` + VPN consent                      | Local DNS-only tunnel for NextDNS.                                                                                                                         |
| `CAMERA`                                              | Scan the pairing QR code (only during pairing).                                                                                                            |
| `RECEIVE_BOOT_COMPLETED`                              | Resume protection after a reboot.                                                                                                                          |

## NextDNS (DNS VpnService)

When `config.nextDns.enabled` is true, `DnsVpnService` establishes a VPN interface that:

- advertises a fake DNS server (`SDT_DNS_FAKE_SERVER`) and routes **only** that `/32`, so all system DNS queries enter the tunnel while every other packet uses the normal network;
- excludes Saidatela itself (`addDisallowedApplication`) so its own HTTPS/DoH traffic never loops;
- parses each IPv4/UDP packet (`dns/DnsPacket.kt`), forwards the DNS message to `https://dns.nextdns.io/<code>` with `application/dns-message` (RFC 8484) and writes the answer back with recomputed IPv4 and UDP checksums.

The tunnel stops when the parent disables NextDNS or the device is unlinked. It keeps running while protection is paused (pausing only concerns app blocking). Only UDP over IPv4 is handled; DNS over TCP, IPv6 DNS servers and DoT/DoH configured by other apps bypass the tunnel. Android allows a single VPN at a time: if the child enables another VPN app the tunnel is revoked (`onRevoke`) and the third party VPN is reported as a `vpn_connected` event.

## Limitations: Device Admin vs Device Owner

Saidatela uses the legacy Device Admin API plus an accessibility service, not Device Owner (managed device). Consequences:

- The child can still reach _Settings > Security > Device admin apps_, _App info_ and _Accessibility_. The accessibility service detects those screens (by text heuristics) and bounces back, but this is best effort: OEM Settings apps with different wording, split screen, or a disabled accessibility service can defeat it.
- Uninstall cannot be hard-blocked. Removing the device admin triggers a warning (`onDisableRequested`) and, when completed, a `protection_disabled` event with method `device_admin_removed` plus a "Protection incomplete" notification.
- Force stop, "clear data", safe mode, factory reset and Android's guest/work profiles are outside the app's control.
- The blocked screen relies on `SYSTEM_ALERT_WINDOW` / accessibility to be started from the background; on some Android 14+ builds the start may be delayed by the system.
- Device Owner mode would make the app unremovable and allow true package suspension, but it requires a factory reset / provisioning of the device, which is why it was ruled out.

## Google Play policy notes

- **Accessibility service**: Play requires the `IsAccessibilityTool` flag to be false for non assistive uses and a prominent in-app disclosure. The onboarding screen explains what the service does before sending the user to Settings, and the service description (`strings.xml`) states that no content is recorded or transmitted. Declare the "Parental control" core functionality in the Play Console _AccessibilityService API_ declaration form.
- **Device admin**: allowed for parental control apps; the Play listing must describe it. Do not request the deprecated password policies (only `force-lock` / `watch-login` are declared).
- **`QUERY_ALL_PACKAGES`**: requires a declaration; parental control is an accepted use case.
- **Background location**: requires a Play Console declaration and the in-app explanation shown in the permissions screen.
- **VpnService**: the app must declare the VPN usage in the Play Console; the tunnel handles only DNS and does not collect traffic.
- **Foreground service special use**: the manifest declares the `PROPERTY_SPECIAL_USE_FGS_SUBTYPE` reason; describe it in the Play Console FGS declaration.

## Verification status

The unit tests (`./gradlew :app:testDebugUnitTest`) and the debug build pass, but the app has not been run on a device yet. Before the first release, exercise on real devices: accessibility bouncing on stock Android and Samsung One UI, the blocked screen over the lock screen, alarm based reactivation with the app killed, the DNS tunnel with IPv6 networks, and FCM delivery in Doze.
