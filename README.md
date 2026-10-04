# Saidatela

Protect your child devices! Saidatela is a parental control platform: native child apps for Android and iOS paired with a parents dashboard on the web. It replaces Qustodio and Xbox Family Settings style controls with one screen time budget per child shared across all of their devices.

## Repository layout

| Folder                                     | What it is                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| [`web/`](web/README.md)                    | Nuxt 4 + Bun web app: landing, features, pricing, support, parents dashboard, parent API, device API, Stripe billing |
| [`android/`](android/README.md)            | Kotlin + Jetpack Compose child app (Device Admin, Accessibility Service, local DNS VPN for NextDNS)                  |
| [`ios/`](ios/README.md)                    | Swift + SwiftUI child app built on the Screen Time API (FamilyControls, ManagedSettings, DeviceActivity)             |
| [`docs/device-api.md`](docs/device-api.md) | The contract between the child apps and the server                                                                   |
| `REQUIREMENTS.md`                          | Product requirements                                                                                                 |

## Features

- Daily screen time budget per child, synced across every device, with 10/20/30/45/60 minute extensions.
- Children can ask for more time from the block screen when time is up; parents get an email with one-click approve / deny links (a request is decided exactly once).
- Allowed hours per weekday; the device is fully blocked outside them.
- App policies (always allow / always block), Settings and store blocking, NextDNS encrypted DNS.
- Schedules (allow only specific apps, or block everything) per weekday and time range.
- Holiday mode with its own limits between two dates, disabled automatically afterwards.
- Location requests shown on a map, and a timeline of app installs, Wi-Fi networks, VPNs, protection pauses and extra time.
- Offline PIN and online one time codes to pause protection, with mandatory auto reactivation for PIN unlocks and a dashboard notification.
- Plans: Free (1 parent, 1 child, 1 device, no custom schedules), Plus (2 parents, 2 children, 2 devices per child, 39 EUR/year), Max (3 parents, 5 children, 5 devices per child, 69 EUR/year), billed through Stripe.

## Quick start

```bash
bun install
bun run dev        # web app on http://localhost:3010, local SQLite unless D1 credentials are set
bun run check      # typecheck + unit tests
```

See `web/README.md` for settings (SetMeUp), `android/README.md` and `ios/README.md` for building the apps.
