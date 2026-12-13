# Saidatela

Protect your child devices! Saidatela is a parental control platform: native child apps for Android, iOS, Windows and macOS paired with a parents dashboard on the web.

## Repository layout

| Folder                                     | What it is                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| [`web/`](web/README.md)                    | Nuxt 4 + Bun web app: landing, features, pricing, support, parents dashboard, parent API, device API, Stripe billing |
| [`android/`](android/README.md)            | Kotlin + Jetpack Compose child app (Device Admin, Accessibility Service, local DNS VPN for NextDNS)                  |
| [`windows/`](windows/README.md)            | Native Windows child app (Windows service, desktop agent and local DNS forwarder for NextDNS)                        |
| [`ios/`](ios/README.md)                    | Swift + SwiftUI child app built on the Screen Time API (FamilyControls, ManagedSettings, DeviceActivity)             |
| [`macos/`](macos/README.md)                | Swift + SwiftUI menu bar child app with Liquid Glass, a root guard daemon and NextDNS through NEDNSSettingsManager   |
| [`cloudflare/`](cloudflare/worker.ts)      | Cloudflare Worker that runs the web app as a Cloudflare Container, deployed on pushes to `master`                    |
| [`docs/device-api.md`](docs/device-api.md) | The contract between the child apps and the server                                                                   |
| `REQUIREMENTS.md`                          | Product requirements                                                                                                 |

## Features

- Install the guardian dashboard from Account on supported browsers and opt into push notifications for time requests and other dashboard alerts.
- Daily screen time budget per child, synced across every device, with 10/20/30/45/60 minute extensions.
- Children can ask for more time from the block screen when time is up; parents get an email with one-click approve / deny links (a request is decided exactly once).
- Time bonuses: a number of self-service bonuses per week or month (for example 5 × 30 minutes per month, at most 2 per day) the child uses on the block screen; once they are used up the child cannot ask for more time (guardians can also turn requests off entirely while bonuses are on), and guardians are warned before giving extra time.
- Allowed hours per weekday; the device is fully blocked outside them.
- App policies (always allow / always block), Settings and store blocking, NextDNS encrypted DNS.
- Schedules (allow only specific apps, or block everything) per weekday and time range.
- Location-based schedules (Max plan only, Android and iOS): the device is usable only inside a chosen area during the given hours.
- Weekly AI advice (Max plan only, off until a parent turns it on for the family in the account settings): recommendations for each child on the dashboard overview, generated every Monday at 6AM in the family timezone and applied in one click. Turned off automatically after 8 weeks without applying any.
- Holiday mode with its own limits between two dates, disabled automatically afterwards.
- Per-child privacy mode disables automatic location collection and keeps only pairing, protection and extra-time timeline events. Manual location requests remain available.
- Plus and Max include battery-friendly automatic location updates when the device moves, at most once every five minutes, shown on the timeline.
- Geocoded street addresses from free on-device geocoding, with Mapbox and Google reverse-geocoding fallback. Location requests shown on a map, and a timeline of app installs, Wi-Fi networks, VPNs, protection pauses, extra time, time bonuses, low battery, removed permissions and (on Android) location services, Wi-Fi and mobile data turned on or off.
- Guardian codes (time based, like 2FA) from the dashboard to pause protection, verified offline on the device, with mandatory auto reactivation after 10 minutes, 1 hour or 24 hours and a dashboard notification.
- Plans: Free (1 parent, 1 child, 1 device, no custom schedules or automatic location), Plus (2 parents, 2 children, 2 devices per child, 39 EUR/year), Max (3 parents, 10 children, 10 devices per child, location-based schedules, weekly AI advice, MCP server for AI assistants, 59 EUR/year), billed through Stripe Managed Payments (merchant of record).
- Support access consent: staff of the admin site only see a family's children, devices and locations while a parent has turned on time-limited support access in the account settings.
- Available in English, Brazilian Portuguese and German: website, dashboard, emails, notifications and all child apps. See [web/README.md](web/README.md#translations) to add a language.

## Quick start

```bash
bun install
bun run dev        # web app on http://localhost:3010, local SQLite unless D1 credentials are set
bun run check      # typecheck + unit tests
```

See `web/README.md` for settings (SetMeUp), `android/README.md`, `ios/README.md`, [`windows/README.md`](windows/README.md) and [`macos/README.md`](macos/README.md) for building the apps.
