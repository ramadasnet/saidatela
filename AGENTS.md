# Chapperone

Parental control platform: native child apps (Android, iOS) paired with a parents dashboard (web).

## Layout

- `web/` - Nuxt 4 + Bun web app: public site, parents dashboard, parent API and device API. MongoDB API (Cloud Firestore with MongoDB compatibility in production).
- `android/` - Kotlin + Jetpack Compose child app (Device Admin + Accessibility Service + local VpnService for DNS).
- `ios/` - Swift + SwiftUI child app built on the Screen Time API (FamilyControls, ManagedSettings, DeviceActivity).
- `docs/` - Shared contracts. `docs/device-api.md` is the source of truth for the device <-> server protocol.

## Conventions

- Logging with `anyhow`, settings with `setmeup`. No hard-coded environment specific values: everything lives in `web/settings*.json` and can be overridden with `CHAPPERONE_*` environment variables.
- Keep the same style and patterns used in the existing source code, paying attention to comments, line breaks and code blocks.
- Every module, function and important block has a brief comment describing what it does.
- Prettier rules are defined in the root `package.json`.
