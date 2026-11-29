# Saidatela Windows child app

Native .NET 8 Windows service and WPF desktop agent installed on the child's PC. They pair with the parents dashboard, enforce screen time, allowed hours, schedules and app policies described in [`docs/device-api.md`](../docs/device-api.md), and report usage, location and timeline events to the server.

## Architecture

```text
windows/
├── Saidatela.sln
├── Directory.Build.props              Shared version and Sdt* build-time settings
├── src/
│   ├── Saidatela.Core/                Pure net8.0 logic, no Windows dependency
│   │   ├── BuildConfig.cs            AssemblyMetadata settings and HTTPS validation
│   │   ├── Data/                     Device API client, models, atomic JSON stores
│   │   ├── Domain/                   Policy, time, allowance, usage, guardian codes and parent access
│   │   ├── Dns/                      DNS message helpers and DoH client
│   │   ├── Ipc/                      Request/response records and JSON-line framing
│   │   └── Sync/                     Command acknowledgement policy
│   ├── Saidatela.Service/             LocalSystem service: Saidatela.Service.exe
│   │   ├── MonitorService.cs         Hosted worker and shutdown handling
│   │   ├── ServiceBrain.cs           IPC dispatch, enforcement and background work
│   │   ├── PipeServer.cs             Named pipe and caller identity validation
│   │   ├── Native/                   WTS, process/token, WLAN and shell-link interop
│   │   ├── System/                   Protected files, device/network info and app inventory
│   │   ├── Sync/                     Heartbeats, commands, protection and event retries
│   │   └── Dns/                      Loopback UDP DNS forwarder and adapter DNS recovery
│   └── Saidatela.App/                 Per-user WPF/WinForms agent: Saidatela.exe
│       ├── App.xaml.cs                Tray, startup and notification balloons
│       ├── MainWindow.cs              Pairing, Windows setup, home and guardian area
│       ├── AgentRuntime.cs            One-second ticks and Windows geolocation
│       ├── ServiceClient.cs           Reconnecting pipe client
│       ├── InstanceRelay.cs           Per-session instance/URI forwarding
│       ├── Native/                   Foreground window, idle time and Win32 helpers
│       ├── Ui/                       Theme, unlock forms and multi-monitor blocked windows
│       └── Resources/                Localized .resx, typed accessors, styles and shield icon
├── tests/Saidatela.Core.Tests/        xUnit: portable logic and API/IPC tests
└── installer/Saidatela.iss            Inno Setup 6 installer
```

### Process model

- **Service:** SCM service name `Saidatela`, automatic start, running as LocalSystem. Owns credentials, state, usage, policy enforcement, app termination, synchronization and machine-wide DNS settings. The service refuses to run as another account. SCM restarts it after failures (5, 15, then 60 seconds; failure count resets after a day).
- **Agent:** runs without elevation in each interactive user session. The machine-wide Run entry starts `Saidatela.exe --background` at sign-in; the service also launches/relaunches it with the user's WTS token. Closing its main window hides it in the tray. The protected child's tray menu has no Exit action; administrator accounts can exit it, though the service watchdog may relaunch it.
- **IPC:** newline-delimited JSON over the `com.saidatela.app` named pipe. The service validates the caller's process, session and token; privileged guardian actions require a short-lived, user/session-bound parent token. Ticks use a connection separate from potentially slow guardian/API operations.
- **Standard-account rule:** the child must use a standard, non-administrator Windows account. Administrator membership, including a deny-only administrator group in a UAC-filtered token, bypasses app restrictions and usage accounting. Guardians should keep administrator credentials private. DNS configuration is machine-wide, not per account.
- **Storage:** `%ProgramData%\Saidatela` is restricted to SYSTEM and Administrators. Credentials are additionally encrypted with DPAPI LocalMachine. State, usage, retry queues and DNS recovery data are persisted atomically. Only the agent's language preference is stored under the user's `%LocalAppData%\Saidatela`.

## Building

Requirements:

- .NET 8 SDK, with NuGet access for Windows targeting packs and project dependencies.
- Windows 10 version 2004 (build 19041) or later, x64, for running the agent; Windows 11 is recommended.
- Inno Setup **6.3 or newer within the 6.x series**, on Windows, to compile the installer (`x64compatible` architecture support).
- Python 3 only when regenerating translations/accessors or the icon; not needed for normal builds.

### Linux

All Windows projects set `EnableWindowsTargeting`; compilation and the portable Core tests work on Linux. WPF templates are not required. WPF and the service cannot run on Linux.

```bash
# If the SDK is installed under ~/.dotnet:
export PATH="$HOME/.dotnet:$PATH" DOTNET_CLI_TELEMETRY_OPTOUT=1
cd windows
dotnet build Saidatela.sln -warnaserror
dotnet test
dotnet format Saidatela.sln --verify-no-changes
```

### Windows (PowerShell)

```powershell
cd windows
dotnet build Saidatela.sln -warnaserror
dotnet test
dotnet format Saidatela.sln --verify-no-changes
```

Install the service through the installer from an interactive user session; do not run `Saidatela.Service.exe` directly from a normal terminal. After installation, `Start-Service Saidatela` / `Stop-Service Saidatela` require an elevated PowerShell. The agent itself must run as the child, not as administrator. Keep the service and agent executables side by side.

### Environment values (`Directory.Build.props`)

Settings become `AssemblyMetadata` attributes, read by Core's `BuildConfig`. Override them with MSBuild `-p:Name=value`; an environment variable of the same name is also imported by MSBuild when no explicit property overrides it. These are build-time values, not a runtime environment configuration file.

| Property                    | Default                  | Purpose                                                                                                                                                  |
| --------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SdtApiBaseUrl`             | `http://localhost:3010`  | Default server origin. Pairing can override it through the advanced server field or the `api` URI parameter.                                             |
| `SdtPairScheme`             | `saidatela`              | Pairing URI scheme. The installer registers `saidatela:`; change its registry entries as well if customizing this property.                              |
| `SdtHeartbeatActiveSeconds` | `60`                     | Heartbeat interval during active use.                                                                                                                    |
| `SdtHeartbeatIdleMinutes`   | `15`                     | Heartbeat interval when idle/locked.                                                                                                                     |
| `SdtAppsSyncHours`          | `24`                     | Installed app inventory refresh interval.                                                                                                                |
| `SdtLocationTimeoutSeconds` | `30`                     | Timeout for Windows geolocation.                                                                                                                         |
| `SdtDohBaseUrl`             | `https://dns.nextdns.io` | DoH base URL; the NextDNS profile code is appended. The current transport bootstraps to NextDNS IPs, so arbitrary providers need a transport change too. |
| `SdtIdleThresholdSeconds`   | `300`                    | Idle time after which foreground use no longer counts toward screen time.                                                                                |

Debug builds allow HTTP for development. Release builds require HTTPS for the API and DoH endpoints; override the development default before publishing. Both publishes must use **the same settings and configuration**, because they share `Saidatela.Core.dll`.

### Publishing and installer

Publish **Service first, then App into the same clean folder**. Do not trim, single-file publish, or copy just the two executables: both dependency manifests, runtime configuration files, satellite resource assemblies and all runtime/native files are needed. Self-contained output includes .NET and Windows Desktop runtime files; no separate .NET runtime installation is required.

From `windows/`, on Linux (Bash):

```bash
# Use a fresh output directory for each release; archive/remove an old publish first.
dotnet publish src/Saidatela.Service/Saidatela.Service.csproj -c Release -r win-x64 --self-contained true -p:PublishTrimmed=false -p:PublishSingleFile=false -p:SdtApiBaseUrl=https://saidatela.com -o publish/win-x64
dotnet publish src/Saidatela.App/Saidatela.App.csproj -c Release -r win-x64 --self-contained true -p:PublishTrimmed=false -p:PublishSingleFile=false -p:SdtApiBaseUrl=https://saidatela.com -o publish/win-x64
```

On Windows (PowerShell), from `windows/`:

```powershell
dotnet publish src/Saidatela.Service/Saidatela.Service.csproj -c Release -r win-x64 --self-contained true -p:PublishTrimmed=false -p:PublishSingleFile=false -p:SdtApiBaseUrl=https://saidatela.com -o publish/win-x64
dotnet publish src/Saidatela.App/Saidatela.App.csproj -c Release -r win-x64 --self-contained true -p:PublishTrimmed=false -p:PublishSingleFile=false -p:SdtApiBaseUrl=https://saidatela.com -o publish/win-x64
& "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe" /DMyAppVersion=0.0.1 installer/Saidatela.iss
```

When publishing on Linux, transfer the entire `publish/win-x64` folder to the same relative location in a Windows checkout, then run the ISCC command. Output: `publish/installer/Saidatela-1.0.0-win-x64-setup.exe`. Keep `MyAppVersion` aligned with the application version in `Directory.Build.props`. Sign the executable payloads before packaging and sign the installer/uninstaller for distribution; signing is not configured here, and unsigned builds may trigger SmartScreen warnings.

The installer:

- Elevates for a per-machine installation to `{autopf}\Saidatela` (normally `C:\Program Files\Saidatela`). Uses built-in English, German and Brazilian Portuguese installer translations plus localized service/error/launch messages.
- On upgrades, waits for the old service to stop before terminating desktop agents and replacing files. It aborts after two minutes rather than force-killing the service during DNS restoration.
- Creates/configures the LocalSystem automatic service, description and SCM recovery actions, and starts it. Startup failure is reported instead of silently proceeding.
- Registers the HKLM Run value and `HKLM\Software\Classes\saidatela` URL protocol, quoting executable paths and URI arguments. Adds a Start menu shortcut and offers to open Saidatela as the original user (not the elevated installer account).
- On uninstall, stops the service, waits for shutdown/DNS restoration, closes agents and deletes the service, Run value and protocol registration. Local ProgramData and per-user preferences are **retained**, including credentials, so an administrator reinstall can preserve pairing. Remove the device from the guardian dashboard to unlink; uninstall alone does not remove the server-side device. Delete retained files only after confirming DNS restoration and intentionally choosing to discard local data.

Start Setup normally and accept UAC rather than using “Run as different user.” Inno's `runasoriginaluser` cannot recover the original unelevated account when Setup was itself launched already elevated. Silent installs do not show the optional launch checkbox; the service watchdog/next sign-in still starts the agent.

## Translations

English is the source language. User-visible agent strings live in `src/Saidatela.App/Resources/Strings.resx`, with matching keys in `Strings.de.resx` and `Strings.pt-BR.resx`. Texts shared with Android retain its translations; Windows setup/service wording is adapted. `Strings.Properties.cs` provides typed accessors, and resource bindings update live when the language selector changes. Numeric/date/time values follow the selected culture; the tick supplies the language for translated API errors.

To add a language (for example French):

1. Copy `Strings.resx` to `Strings.fr.resx`, translate every value and keep exactly the same keys, .NET format placeholders (`{0}`, `{1:D2}`) and `_one` / `_other` variants. Languages needing more plural categories also require extending `Strings.Plural` and the resources.
2. Add `fr` to the choices in `MainWindow.FillLanguages` and the allowed persisted languages in `Settings.Load`; add a localized language-name key to all resource files and its typed accessor. Add server translations separately if API error messages must also support the language.
3. Keep `Resources/generate_assets.py` in sync: it regenerates the three existing resource files/accessors from Android XML plus Windows additions, so manual edits to those generated files otherwise get overwritten. Extend the generator before regenerating a new language. Run `dotnet format` after regeneration.
4. Build and check that resource key sets match, then exercise all screens in the new language on Windows, including long labels, guardian code errors, blocked windows and tray balloons. Installer languages are independent: add the corresponding Inno `.isl` and all custom messages in `Saidatela.iss` too.

Resource parity check from `windows/`:

```bash
python3 - <<'PY'
from pathlib import Path
import xml.etree.ElementTree as ET
files = sorted(Path("src/Saidatela.App/Resources").glob("Strings*.resx"))
keys = [{n.attrib["name"] for n in ET.parse(p).getroot().findall("data")} for p in files]
for p, k in zip(files, keys):
    print(f"{p.name}: {len(k)} keys")
assert all(k == keys[0] for k in keys), "Resource keys differ"
print("Identical key sets: True")
PY
```

## Runtime behaviour

- **Pairing:** enter the dashboard's 10-character code, optionally with a custom HTTPS server origin. `saidatela://pair?code=...&api=...` prefills pairing; another launch forwards the URI to the per-session instance. Windows has no QR camera flow.
- **Onboarding:** checks service connectivity, warns about administrator accounts, links to optional location/notification settings. There is no PIN step; legacy onboarding state from older versions counts as finished.
- **Enforcement:** one-second agent ticks contain the foreground executable/PID/HWND, idle seconds and session lock state. UWP windows hosted by `ApplicationFrameHost` resolve through child windows. IDs are lowercase executable names, such as `chrome.exe`, not installation paths. Exempt names (`explorer.exe`, `saidatela.exe`, ...) only apply to binaries in the Windows or installation directory; a renamed copy elsewhere is enforced as `unverified-<name>`. Release builds accept pipe connections only from the installed `Saidatela.exe`. The agent posts `WM_CLOSE` when requested; the service validates the target and can terminate it after the close grace period. Blocked windows cover each monitor, ignore Alt+F4 and reassert topmost/focus. The active block survives focus moving onto the exempt Saidatela overlay and is re-evaluated against current policy.
- **Usage:** cached policy works offline; family timezone/date resets, idle/locked exclusions, per-app tracking and simultaneous-session accounting live in Core. Exempt and always-allowed apps do not consume the budget.
- **Unlock:** the home screen and every blocked screen show a visible **Guardian area** button that opens the guardian code form. The guardian code is a TOTP (RFC 6238, HMAC-SHA256) the parent reads in the dashboard; the service verifies it offline with the cached `guardianCode` parameters (`docs/device-api.md`), rejects reused codes by persisting the last accepted counter in `state.json`, and applies an attempt lockout. A valid code pauses protection locally for 10 minutes, 1 hour or 24 hours and queues `POST /api/device/protection` (`method: "code"`). From the home screen it also opens the guardian area for 15 minutes; leaving it resumes protection. Reactivation deadlines are persisted and enforced by the service, including offline.
- **More time:** the time-up screen offers configured presets, submits a request and polls its state every ten seconds. Approved extra time is refreshed through a heartbeat; allowance/window warnings and extra-time notices appear as tray balloons.
- **Time bonuses:** when guardians configured them, the time-up screen shows the remaining bonuses and a "Use a time bonus" button (`POST /api/device/bonus`, never queued). The service applies the returned state like a heartbeat, so the block lifts at once. When every bonus of the week/month is used, "Ask for more time" is hidden. The home time-left card shows the remaining bonuses.
- **Synchronization:** no Windows push token/FCM. Heartbeats run during active use and less often while idle, with extra refreshes on app open, network changes and remaining-time minute boundaries below 15 minutes. Commands (state refresh, protection, location, etc.) arrive in heartbeat responses. Network/API failures back off; pending events/protection reports and command acknowledgements are retried.
- **Installed apps:** inventory combines Start Menu shortcuts with executable IDs observed in foreground use. It is not an exhaustive list of every binary on disk. Wi-Fi, VPN and app changes feed timeline events.
- **Location:** the per-user agent answers location commands with Windows `Geolocator`; requires enabled Windows location services and permission, and can return an error/timeout if unavailable.
- **Service unavailable:** the agent reconnects automatically and shows a calm service-not-running screen instead of crashing. A deliberate service stop queues `service_stopped` tamper information; ordinary system shutdown does not. Offline delivery remains best effort until the service runs again.
- **Unlink:** an API `401` clears local pairing, cached state (including the guardian code parameters and last accepted counter), usage, queues and restores DNS; the agent returns to pairing. The installed service remains available for pairing again.

## Permissions rationale

| Privilege / access                                       | Why                                                                                                                                                                   |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installer administrator elevation                        | Write Program Files/HKLM, create/remove the service and register machine-wide startup/protocol entries.                                                               |
| Service LocalSystem                                      | Launch an unelevated agent in interactive WTS sessions, inspect process/token identities, terminate restricted apps, read WLAN/device details and change adapter DNS. |
| Restricted ProgramData ACL + DPAPI LocalMachine          | Keep tokens, guardian code secrets, usage and policy out of the standard child's reach. DPAPI alone is not a substitute for the file ACL.                                      |
| Named-pipe caller process/session/token validation       | Prevent another session or an arbitrary pipe client from claiming foreground windows or guardian authority.                                                           |
| Foreground window / process metadata and last-input time | Identify apps and count active screen time; no window contents or keystrokes are collected.                                                                           |
| Session-switch notifications                             | Exclude locked/disconnected sessions from usage.                                                                                                                      |
| Windows location services (optional)                     | Answer guardian location requests through the desktop agent.                                                                                                          |
| Windows notifications (optional)                         | Display time warnings, extra time and incomplete-protection tray balloons. Focus Assist / Do Not Disturb can suppress them.                                           |

## NextDNS (local DNS forwarder)

When configured, the service binds UDP port 53 on `127.0.0.1` and `::1`, journals the current per-adapter IPv4/IPv6 DNS settings and points active adapters at loopback. DNS wire messages are forwarded over HTTPS (`application/dns-message`, RFC 8484) to the NextDNS profile endpoint. The transport connects to fixed NextDNS bootstrap IPs while preserving the HTTPS hostname/TLS validation, avoiding a recursive dependency on its own forwarder. It does not proxy other traffic or create a VPN interface.

Adapter changes are reapplied as networks change. DNS remains enabled while app protection is paused. Disabling NextDNS, unlinking or stopping the service restores journaled DNS configuration; recovery data is retained if restoration fails so it can be retried. Do not delete `%ProgramData%\Saidatela\dns-backup.json` while loopback DNS may still be configured. If the service is stopped/crashed and name resolution fails, have an administrator restart the service or inspect adapter DNS and restore the intended DHCP/static configuration before removing recovery files.

## Limitations

- This is not kiosk/MDM protection. Administrators can stop/uninstall the service, modify files, change DNS or disable startup. Administrator accounts are intentionally not screen-time restricted; UAC does not make an administrator account a protected standard account.
- Safe mode, booting another OS/recovery environment, firmware changes and offline disk access are outside the app's control. Protect administrator credentials, firmware boot options and disk encryption separately.
- Enforcement requires the Windows service and per-session agent. WTS launching, foreground focus restrictions, secure desktops, protected/elevated processes, alternative shells, remote sessions and Windows updates can affect behavior. A missing agent cannot report foreground usage while it is being relaunched.
- No push: online state changes and locate requests can wait until the next heartbeat, particularly during idle periods. Local policy and persisted reactivation do not require a push connection.
- Only UDP DNS is handled. DNS over TCP is not handled; applications with their own DoH/DoT, VPNs, alternative DNS configuration or cached answers can bypass filtering. Another local port-53 listener can prevent the forwarder from binding. Both network filtering and adapter restoration need real-network testing.
- Location is optional and depends on Windows permissions, services and available positioning data. Tray balloons depend on Windows notification settings.
- Only self-contained **win-x64** packaging is specified here; ARM64/x86 installers, Microsoft Store/MSIX packaging, code signing and automatic app updates are not implemented.

## Verification status

The solution builds with warnings treated as errors and its Core unit tests pass on Linux. `dotnet format --verify-no-changes` and the web compatibility checks are part of the final build checks. The Windows service, WPF UI and Inno installer have **not yet been run on Windows**; compiling the .NET projects does not verify installer behavior or visuals.

Before release, compile and exercise the installer on Windows 10/11 x64: clean install, upgrade, uninstall, paths with spaces, standard-child/UAC/administrator account combinations, original-user launch, sign-in startup, URI forwarding, service recovery and graceful shutdown. Verify SCM/ACL/DPAPI/WTS behavior, all translated screens and light/dark themes, multiple monitors/mixed DPI, locked/idle/remote sessions, UWP foreground resolution, close/kill enforcement, guardian code lockout/replay rejection and reactivation after reboot, real geolocation and notifications. Test NextDNS over IPv4/IPv6, DHCP/static and changing adapters, interrupted service execution and DNS restoration on stop/unlink/uninstall. Confirm the Run value and protocol are removed and retained data has the intended permissions.
