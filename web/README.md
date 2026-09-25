# Saidatela web

Nuxt 4 application running on Bun: public website, parents dashboard, parent API and the device API consumed by the Android and iOS child apps.

## Stack

- TypeScript, Nuxt 4, Vue 3, Pinia, running with Bun (Nitro `bun` preset).
- MongoDB API: works with MongoDB, Cloud Firestore with MongoDB compatibility and Amazon DocumentDB. Data stays portable between them.
- Logging with [anyhow](https://github.com/igoramadas/anyhow), settings with [setmeup](https://github.com/igoramadas/setmeup).
- Stripe for yearly subscriptions, Firebase Cloud Messaging (HTTP v1) for push hints to devices, Mapbox GL for the device map.

## Settings

Nothing is hard coded. SetMeUp loads, in order:

1. `settings.json` - defaults for every environment.
2. `settings.<env>.json` - `settings.development.json` / `settings.production.json`, where `env` is `APP_ENV` if set, otherwise `NODE_ENV`.
3. `settings.local.json` - optional, gitignored, personal overrides.
4. `settings.secret.json` - gitignored credentials, see `settings.secret.example.json`.
5. Environment variables prefixed with `SAIDATELA_`, one underscore per level: `SAIDATELA_database_uri`, `SAIDATELA_auth_google_clientId`, `SAIDATELA_stripe_secretKey`, `SAIDATELA_plans_plus_stripePriceId`.

The tree is validated with a zod schema in `server/utils/settings.ts` at startup. Set `SAIDATELA_SETTINGS_DIR` when the settings files do not live in the working directory. Public values needed by the browser (app name, prices, Mapbox token, login providers) are derived from the same settings in `nuxt.config.ts`.

Key groups:

| Group                          | Purpose                                                                                   |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| `app`                          | Name, public URL, support email, Chatbase embed URL, default family timezone, store links |
| `database`                     | MongoDB URI, database name, pool sizes                                                    |
| `auth`                         | Session cookie, magic link and invite lifetimes, Google and Microsoft OAuth clients       |
| `security.sessionSecret`       | HMAC secret for sessions, pairing codes, deactivation codes and magic links (required)    |
| `mail`                         | SMTP for magic links and invitations                                                      |
| `devices`                      | Code lengths and lifetimes, heartbeat cadence, offline threshold, retention               |
| `screenTime`                   | Extra time presets, reactivation presets, defaults for new children                       |
| `plans`                        | Limits and prices for Free, Plus and Max, plus the Stripe price ids                       |
| `stripe`, `firebase`, `mapbox` | Third party credentials                                                                   |

## Development

```bash
bun install
# MongoDB on localhost:27017 (settings.development.json), or point SAIDATELA_database_uri elsewhere
bun run dev            # http://localhost:3010
bun run typecheck
bun test
```

Login providers appear on `/login` only when configured (Google or Microsoft client id, or SMTP for magic links). OAuth callback URLs are `<app.url>/api/auth/google/callback` and `<app.url>/api/auth/microsoft/callback`.

## Production

```bash
bun run build
NODE_ENV=production bun run start   # .output/server/index.mjs
```

Or use the `Dockerfile`. Provide the secrets through `settings.secret.json` or `SAIDATELA_*` variables. Stripe webhooks point to `<app.url>/api/webhooks/stripe` and must subscribe to `checkout.session.completed` and `customer.subscription.*`.

## Layout

- `app/` - pages, layouts, components, stores (Pinia) and composables of the dashboard and the public site.
- `server/api/` - HTTP routes. `server/api/device/` is the device API described in `../docs/device-api.md`.
- `server/domain/` - business logic: auth, family and plans, children configuration, devices (pairing, state, protection, commands, push), usage, events, billing, mail.
- `server/data/collections.ts` - typed collections and indexes.
- `shared/` - types and pure rules (time zones, effective daily limits, holiday mode, schedules) shared by server, client and tests.
- `tests/` - `bun test` unit tests.

## Parent API

All routes require the parent session unless noted. The dashboard sends it as a cookie. `POST /api/mcp` accepts that cookie or `Authorization: Bearer`. A session created for an assistant is accepted only by that endpoint, and turning MCP off revokes it. Responses are JSON.

| Route                                                                                                                                                          | Purpose                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `GET /api/me`                                                                                                                                                  | Current parent (public)                                              |
| `GET/PATCH /api/account` · `POST /api/account/agent-session`                                                                                                   | Account preferences (MCP opt-in) and an MCP-only assistant session   |
| `POST /api/mcp`                                                                                                                                                | MCP tools for the signed-in parent. Refused unless MCP is enabled    |
| `GET /api/auth/{google,microsoft}` · `POST /api/auth/magic-link` · `POST /api/auth/logout`                                                                     | Authentication                                                       |
| `GET/PATCH /api/family` · `POST /api/family/invites` · `DELETE /api/family/invites/:id` · `POST /api/family/invites/accept` · `DELETE /api/family/members/:id` | Family and linked parents                                            |
| `GET/POST /api/children` · `GET/PATCH/DELETE /api/children/:id`                                                                                                | Children and their configuration (`config` accepts partial sections) |
| `POST /api/children/:id/extra-time` · `GET /api/children/:id/usage` · `GET /api/children/:id/events` · `POST /api/children/:id/devices`                        | Screen time, history, timeline, device registration                  |
| `GET /api/devices` · `GET/PATCH/DELETE /api/devices/:id` · `POST /api/devices/:id/{pairing-code,locate,deactivation-code,reactivate}`                          | Devices                                                              |
| `GET /api/notifications` · `POST /api/notifications/read`                                                                                                      | Dashboard notifications                                              |
| `POST /api/billing/checkout` · `POST /api/billing/portal` · `POST /api/webhooks/stripe`                                                                        | Billing                                                              |
| `GET /api/health` · `GET /api/ready`                                                                                                                           | Probes                                                               |
