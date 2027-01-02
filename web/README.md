# Saidatela web

Nuxt 4 application running on Bun: public website, parents dashboard, parent API and the device API consumed by the Android, iOS and Windows child apps.

## Stack

- TypeScript, Nuxt 4, Vue 3, Pinia, running with Bun (Nitro `bun` preset).
- Cloudflare D1 (SQLite). Local development uses a SQLite file; production uses the D1 HTTP API when account, database and API token are set.
- Logging with [anyhow](https://github.com/igoramadas/anyhow), settings with [setmeup](https://github.com/igoramadas/setmeup).
- Stripe with Managed Payments (merchant of record) for yearly subscriptions, Firebase Cloud Messaging (HTTP v1) for push hints to devices, Mapbox GL for the device map.

## Settings

Nothing is hard coded. SetMeUp loads, in order:

1. `settings.json` - production defaults, with credentials left empty.
2. `settings.development.json` - development-only overrides (local SQLite, sandbox billing, debug logs, the dev site URL). SetMeUp selects an environment file by `APP_ENV` if set, otherwise `NODE_ENV`.
3. `settings.local.json` - optional, gitignored, personal overrides.
4. `settings.secret.json` - gitignored credentials, see `settings.secret.example.json`.
5. Environment variables prefixed with `SDT_`, one underscore per level: `SDT_database_sqlite_path`, `SDT_database_d1_apiToken`, `SDT_auth_google_clientId`, `SDT_stripe_secretKey`, `SDT_plans_plus_stripe_productId`.

The tree is validated with a zod schema in `server/utils/settings.ts` at startup. Set `SDT_SETTINGS_DIR` when the settings files do not live in the working directory. Public values needed by the browser (app name, prices, Mapbox token, login providers) are derived from the same settings in `nuxt.config.ts`.

The staff Devices settings control two deployment-wide Timeline thresholds, both 300 seconds by default: `devices.timeline.wifiDisconnectAfterSeconds` (confirmed off Wi-Fi via heartbeats) and `devices.timeline.appUsedAfterSeconds` (uninterrupted foreground use on Android). The same keys can be overridden through SetMeUp.

| Previous override                         | SetMeUp override                                                 |
| ----------------------------------------- | ---------------------------------------------------------------- |
| `NUXT_DEVTOOLS`                           | `SDT_devtools_enabled`                                           |
| `NUXT_PUBLIC_MAPBOX_DEFAULT_CENTER`       | `SDT_mapbox_defaultCenter` (comma-separated longitude, latitude) |
| `NUXT_PUBLIC_TIMEZONE_FALLBACKS`          | `SDT_app_timezoneFallbacks` (comma-separated IANA zone names)    |
| `SDT_ai_baseUrl`                          | `SDT_ai_provider_baseUrl`                                        |
| `SDT_ai_apiKey`                           | `SDT_ai_provider_apiKey`                                         |
| `SDT_ai_model`                            | `SDT_ai_provider_model`                                          |
| `SDT_ai_timeoutMs`                        | `SDT_ai_provider_timeoutMs`                                      |
| `SDT_ai_openRouterDefaultModel`           | `SDT_ai_openrouter_defaultModel`                                 |
| `SDT_ai_lookbackDays`                     | `SDT_ai_advice_lookbackDays`                                     |
| `SDT_ai_adviceWeekday`                    | `SDT_ai_advice_weekday`                                          |
| `SDT_ai_adviceTime`                       | `SDT_ai_advice_time`                                             |
| `SDT_ai_adviceInactiveWeeks`              | `SDT_ai_advice_inactiveWeeks`                                    |
| `SDT_app_supportEmail`                    | `SDT_app_support_email`                                          |
| `SDT_app_ragpulseUrl`                     | `SDT_app_support_ragpulse_url`                                   |
| `SDT_app_ragpulseProjectId`               | `SDT_app_support_ragpulse_projectId`                             |
| `SDT_database_accountId`                  | `SDT_database_d1_accountId`                                      |
| `SDT_database_databaseId`                 | `SDT_database_d1_databaseId`                                     |
| `SDT_database_apiToken`                   | `SDT_database_d1_apiToken`                                       |
| `SDT_database_localPath`                  | `SDT_database_sqlite_path`                                       |
| `SDT_admin_sessionHours`                  | `SDT_admin_session_hours`                                        |
| `SDT_admin_supportAccessDays`             | `SDT_admin_supportAccess_days`                                   |
| `SDT_auth_sessionCookie`                  | `SDT_auth_session_cookie`                                        |
| `SDT_auth_sessionDays`                    | `SDT_auth_session_days`                                          |
| `SDT_devices_codeLength`                  | `SDT_devices_pairing_codeLength`                                 |
| `SDT_devices_pairingCodeMinutes`          | `SDT_devices_pairing_codeMinutes`                                |
| `SDT_devices_heartbeatSeconds`            | `SDT_devices_heartbeat_activeSeconds`                            |
| `SDT_devices_idleHeartbeatMinutes`        | `SDT_devices_heartbeat_idleMinutes`                              |
| `SDT_devices_offlineAfterMinutes`         | `SDT_devices_heartbeat_offlineAfterMinutes`                      |
| `SDT_devices_eventsRetentionDays`         | `SDT_devices_retention_eventsDays`                               |
| `SDT_devices_usageRetentionDays`          | `SDT_devices_retention_usageDays`                                |
| `SDT_screenTime_defaultDailyLimitMinutes` | `SDT_screenTime_defaults_dailyLimitMinutes`                      |
| `SDT_screenTime_defaultWindow`            | `SDT_screenTime_defaults_window`                                 |
| `SDT_screenTime_defaultWindow_start`      | `SDT_screenTime_defaults_window_start`                           |
| `SDT_screenTime_defaultWindow_end`        | `SDT_screenTime_defaults_window_end`                             |

Replace old keys in the deployment environment and in Infisical before restarting web and admin; there are no compatibility aliases. In the plan names above, use `free`, `plus`, or `max` for `<plan>` (only paid plans use Stripe). Apply the same hierarchy to JSON overrides in `settings.local.json` and `settings.secret.json`. Supply settings used by Nuxt before running the dev server or building the app. Relative `database.sqlite.path` values resolve against the settings directory so web and admin share the same development database.

At runtime, `CLOUDFLARE_API_TOKEN` can supply a missing `SDT_database_d1_apiToken` when both D1 IDs are set, or a missing `SDT_mail_password` when the default Cloudflare SMTP transport is unchanged. An explicit nonempty feature credential takes precedence. Give the runtime token only the D1 and/or Email Sending permissions it needs.

Key groups:

| Group                          | Purpose                                                                                                                                                                                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai`                           | `provider` settings for an OpenAI-compatible endpoint, `openrouter.defaultModel` for the OpenRouter fallback, and `advice` settings for the lookback, weekly schedule and inactivity cutoff                                                                     |
| `app`                          | Name, public URL, `support.email`, `support.ragpulse` chat URL and project ID, download links, and the `analytics.umami` script URL and website ID (read at runtime; public pages plus dashboard sections, no IDs, names or titles; empty ID disables tracking) |
| `database`                     | Development SQLite path (`sqlite.path`), remote `d1` credentials and purge interval                                                                                                                                                                             |
| `auth`                         | `session` cookie and lifetime, magic link and invite lifetimes, Google, Microsoft and Apple OAuth clients                                                                                                                                                       |
| `security.sessionSecret`       | HMAC secret for sessions, pairing codes, guardian codes and magic links (required)                                                                                                                                                                              |
| `mail`                         | SMTP for magic links, invitations and time request emails (Cloudflare by default, only `password` is required)                                                                                                                                                  |
| `devices`                      | Code lengths and lifetimes, heartbeat cadence, offline threshold, retention                                                                                                                                                                                     |
| `review`                       | App store review access: `familyId` of the demo family, a reusable `pairingCode`, and `emailDomains` whose logins sign in as that family owner (empty `familyId` disables it)                                                                                   |
| `screenTime`                   | Extra time presets, reactivation presets, defaults for new children                                                                                                                                                                                             |
| `admin`                        | Admin site: `url` origin (empty derives it from `app.url`), `allowedEmails`, `google` OAuth client (falls back to `auth.google`), `session.hours`, and `supportAccess.days` for the parent's support consent                                                    |
| `plans`                        | Limits and prices for Free, Plus and Max. Paid plans use `stripe.productId` and `stripe.priceId`; shown prices are loaded from Stripe at startup                                                                                                                |
| `promo`                        | Plan given for free to every family until `endsAt` (empty disables it)                                                                                                                                                                                          |
| `jobs`                         | Secret and cron schedules of the scheduled jobs (see below)                                                                                                                                                                                                     |
| `stripe`, `firebase`, `mapbox` | Third party credentials (`stripe.secretKey` decides between test and live mode)                                                                                                                                                                                 |

### Secrets from Infisical

The `SDT_infisical_*` variables configure the startup connection, not application settings. The older uppercase names (`SDT_INFISICAL_CLIENT_ID`, `SDT_INFISICAL_SECRET_PATH` and so on) still work and are used when the matching `SDT_infisical_*` variable is unset or empty.

Instead of putting every secret in `settings.secret.json`, the app can load them from Infisical when it starts. Create a machine identity with Universal Auth and read access to the project environment, then set only `SDT_infisical_clientId`, `SDT_infisical_clientSecret` and `SDT_infisical_projectId` (plus `SDT_infisical_environment` if it is not `prod`) in the environment. Store the settings in Infisical under SetMeUp's names: the settings path with `_` for each level and no prefix, for example `auth_google_clientId` or `ai_provider_apiKey`.

| Variable                     | Description                                                                                     | Default when unset                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `SDT_infisical_clientId`     | Infisical Universal Auth client ID; when set, startup loads the other variables from Infisical. | Unset; Infisical is not used                  |
| `SDT_infisical_clientSecret` | Infisical Universal Auth client secret.                                                         | Unset; required with `SDT_infisical_clientId` |
| `SDT_infisical_projectId`    | Infisical project ID.                                                                           | Unset; required with `SDT_infisical_clientId` |
| `SDT_infisical_environment`  | Infisical environment slug.                                                                     | `prod`                                        |
| `SDT_infisical_secretPath`   | Infisical folder path that holds the secrets.                                                   | `/`                                           |
| `SDT_infisical_siteUrl`      | Infisical instance URL, for the EU cloud or a self-hosted instance.                             | `https://app.infisical.com`                   |

Settings are loaded by SetMeUp: the settings files, then `loadFromInfisical` (run once when the settings module is first imported, so also by the Nuxt config during dev, builds and typechecks when the variables are set), then the `SDT_` environment variables. Any defined `SDT_` environment variable (including an empty string) wins over the vault, which wins over settings files. A `CLOUDFLARE_API_TOKEN` secret in the vault is used when the `CLOUDFLARE_API_TOKEN` environment variable is unset or empty (see above), and `make cron-deploy` passes it to wrangler. Use HTTPS for Infisical except on localhost. If Infisical cannot be reached, the process exits on startup. Secrets are never written to disk; rotate a secret in Infisical and restart the app to apply it. Tests never contact Infisical.

### Email senders

Both senders use the same SMTP connection and credentials. Set the addresses in **Email** in the admin settings, or configure:

| Setting            | Environment variable   | Infisical secret   | Used for                                                                                                          |
| ------------------ | ---------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `mail.from`        | `SDT_mail_from`        | `mail_from`        | Messages that can receive replies (default: `Saidatela <info@saidatela.com>`).                                    |
| `mail.noreplyFrom` | `SDT_mail_noreplyFrom` | `mail_noreplyFrom` | Magic sign-in links, guardian invitations and extra-time requests (example: `Saidatela <noreply@saidatela.com>`). |

If `mail.noreplyFrom` is empty, automated emails use `mail.from`. Make sure the SMTP provider authorizes both addresses. Use a mailbox or alias configured not to accept replies if you need to reject replies outright. The app does not send welcome or billing emails through SMTP; any Stripe billing emails are configured in Stripe.

### Mapbox tokens

Create two distinct [Mapbox public access tokens](https://docs.mapbox.com/help/dive-deeper/access-tokens/) with the default public scopes. Neither token needs secret scopes.

| Use                                  | Settings key         | Environment variable     | Infisical secret     | URL restrictions                                                                                                             |
| ------------------------------------ | -------------------- | ------------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Browser maps and the location editor | `mapbox.token`       | `SDT_mapbox_token`       | `mapbox_token`       | Allow `https://saidatela.com` and any other origin that actually serves the map. Use a separate token for local development. |
| Server-side reverse geocoding        | `mapbox.serverToken` | `SDT_mapbox_serverToken` | `mapbox_serverToken` | None. Server requests do not carry the browser referrer needed for URL restrictions.                                         |

Only the browser token is sent to the client. If the server token is empty or unset, reverse geocoding uses `mapbox.token` for compatibility. Set the server token before URL-restricting the browser token, then restart the web app to load the new settings.

If pins appear over a blank map, check the browser Network panel for the style's Mapbox TileJSON and vector tile requests, not just the style request. A style can return 200 while the tile requests return 401 or 403. In that case, check that the deployed browser token has the default public scopes (including `styles:tiles`) and that its URL restrictions allow the dashboard origin; do not substitute a server or secret token.

### Guardian dashboard app and Web Push

The dashboard is installable over HTTPS (or on localhost). In dashboard **Account**, use **Install app** when offered by the browser. On iPhone and iPad, use Safari's **Share → Add to Home Screen**, then open the installed app. The dashboard requires an internet connection; its service worker does not cache pages or family data.

To regenerate the Android maskable dashboard icons from the web favicon, run `python3 web/scripts/generate-maskable-icons.py` from the repo root with FFmpeg's `librsvg` decoder installed.

Web Push VAPID keys are generated automatically on first use and stored in D1 (`app_state`), so push notifications work out of the box with no manual setup. To supply or rotate your own key pair or override the VAPID contact, optionally configure:

| Setting                                                 | Environment variable     | Infisical secret     |
| ------------------------------------------------------- | ------------------------ | -------------------- |
| `webPush.publicKey`                                     | `SDT_webPush_publicKey`  | `webPush_publicKey`  |
| `webPush.privateKey`                                    | `SDT_webPush_privateKey` | `webPush_privateKey` |
| `webPush.subject` (optional `mailto:` or HTTPS contact) | `SDT_webPush_subject`    | `webPush_subject`    |

The default contact is `mailto:<app.support.email>`. Keep any custom private keys out of source control. After rotating the pair, guardians need to turn their browser's notifications off and on again.

Guardians opt in separately on each browser or installed app via **App settings → Push notifications**. Push mirrors existing dashboard notifications without showing names or activity details on the lock screen; time request emails are unchanged. Signing out removes the subscription for that browser only, and providers' expired endpoints are pruned automatically. The additive `push_subscriptions` and `app_state` tables are created by the usual D1 schema bootstrap.

### Dashboard app lock

Installed dashboard apps that report a user-verifying platform authenticator (such as supported Android and iOS devices) can opt in on first use or in **App settings → App lock**. WebAuthn lets the device verify with biometrics or its screen lock; Saidatela does not receive either. Use the configured `app.url` origin over HTTPS for WebAuthn (localhost works for development).

The app asks for verification on launch and after five minutes in the background. Protected APIs require a current server-side unlock lease for an enrolled sign-in. The lock applies to that browser/app session, not to the whole account; signing in again starts a fresh session that can be enrolled separately. Each enrollment registers its passkey with its own random WebAuthn user handle, so enrolling another session on the same device does not replace an earlier session's passkey. Tabs share enroll, disable, lock and unlock state over a `BroadcastChannel`, and any tab that gets a 423 from the API locks even if it never saw the enrollment.

**Sign in with email instead** on the lock screen asks for confirmation before discarding unsaved edits, then signs out and opens the email-only login. Push notifications pause during recovery and resume after signing back into the same account in the same browser or installed app if notification permission is still granted. While magic links are configured, the browser keeps an httpOnly `saidatela_app_lock_recovery` cookie for an hour, or until its next sign in: Google, Microsoft and Apple are hidden on `/login` and refused when started, so a provider session still signed in on the device cannot get back in. The same applies while the browser still holds a locked session (enrolled, not unlocked): `/login` sends it to the lock screen, and provider sign in is refused both when started and when it returns to the callback. This is defence in depth, not a hard barrier: after the hour, or after clearing site data, `/login` offers every provider again. The window is short because an installed iOS app does not share cookies with Safari, where the emailed link may open.

The D1/SQLite schema bootstrap adds `app_lock_credentials` and `app_lock_challenges`. Rolling back to the previous build stops enforcing app lock; to remove enrollment data as well, drop those two tables and clear the corresponding bootstrap marker from `app_schema` before reapplying the migration.

## Development

```bash
bun install
# SQLite at data/saidatela.sqlite, or set SDT_database_d1_accountId, SDT_database_d1_databaseId and SDT_database_d1_apiToken
bun run dev            # http://localhost:3010
make dev               # same, plus the Cloudflare Tunnel for app.url
bun run typecheck
bun test
```

`make dev` runs the `saidatela-dev` Cloudflare Tunnel with the credentials in `.cloudflared/credentials.json` (not committed). It generates `.cloudflared/config.yml` from `app.url`: the `app.url` host routes to port 3010, and the same host with an `-admin` suffix on the first label routes to port 3011 (the admin site, see below). Both hostnames need a DNS route to the tunnel (`cloudflared tunnel route dns saidatela-dev <host>`).

Login providers appear on `/login` only when configured (Google, Microsoft or Apple client id, or the SMTP password for magic links). Magic links only sign in: an address without an account is rejected at verification, so accounts are always created through one of the OAuth providers. The login page asks `GET /api/auth/providers` which methods are configured, so secrets loaded into the environment at startup (Infisical) also enable them. OAuth callback URLs are `<app.url>/api/auth/google/callback`, `<app.url>/api/auth/microsoft/callback` and `<app.url>/api/auth/apple/callback` (Apple posts to it). For Apple, `auth.apple.clientId` is the Services ID, and `teamId`, `keyId` and `privateKey` (the `.p8` contents or a path to it) come from the Sign in with Apple key. Every provider signs in to the account with the same verified email address, and the provider is linked to it on first use. Apple users who hide their email get a private relay address, which only matches an account created with that address. Microsoft accepts personal accounts only (the `consumers` endpoint, and the ID token tenant is checked): work and school addresses are set by the organization and do not prove ownership, so those users sign in with another option. The Microsoft app registration must allow personal accounts.

## Production

```bash
bun run build
NODE_ENV=production bun run start   # .output/server/index.mjs
```

Or use the `Dockerfile` (`make docker-build`, the build context is the repository root). Production requires `SDT_database_d1_accountId`, `SDT_database_d1_databaseId` and a D1 API token: `SDT_database_d1_apiToken` (or the same key in `settings.secret.json`), or `CLOUDFLARE_API_TOKEN` as a runtime fallback when that key is empty. It does not fall back to the local SQLite file. Stripe webhooks point to `<app.url>/api/webhooks/stripe` and must send `checkout.session.completed` and every `customer.subscription.…` event type (other events are ignored). Every event makes the server read the current subscription from Stripe, so their order does not matter. Set the endpoint's signing secret as `stripe.webhookSecret`: without it, the secret key and a paid plan, billing stays off.

**Upgrading from a Paddle database:** the `paddle_*` columns of `families` were replaced by `stripe_*` ones and existing tables are not altered on startup, so recreate the whole database (the SQLite file, or the D1 database) before starting web and admin. This deletes all of its data. Paddle subscriptions are not transferred: cancel any that are still active in Paddle.

Checkout is a Stripe-hosted Checkout Session with Managed Payments enabled (Stripe is the merchant of record and handles taxes), so Managed Payments must be activated on the Stripe account. Each paid plan is a Stripe product (`plans.<plan>.stripe.productId`, which maps subscriptions to plans) with a Managed Payments eligible tax code and a yearly EUR price (`plans.<plan>.stripe.priceId`, the one sold). Prices must include tax (`tax_behavior` inclusive). The customer portal must be enabled in the Stripe Dashboard for `POST /api/billing/portal`.

Switching plans changes the running subscription, prorated by Stripe. `POST /api/billing/checkout` first answers what the change costs and applies it only when called again with that amount as `approved`; if the change costs more by then, it is refused. An upgrade to Max is charged right away, a switch to Plus is credited on the next bill. Changes are refused while a payment is due or a cancellation is scheduled.

The owner downgrades to Free from the family page: the Stripe subscription is set to cancel at the end of the paid period (`scheduled_cancel`), so the family keeps its plan until then and moves to Free when Stripe sends `customer.subscription.deleted`. Until that day the family page shows the scheduled downgrade with a button to reactivate the subscription (which removes the scheduled cancellation).

## Legal pages

`/terms`, `/privacy` and `/impressum` are written per language in `shared/legal` and filled in with `app.operator`, `app.url` and `app.support.email`. Change `app.operator` (and review the texts) when self-hosting. These values are fixed at build time: rebuild after changing them, or override them on a running build or published image with `NUXT_PUBLIC_OPERATOR_NAME`, `NUXT_PUBLIC_OPERATOR_STREET`, `NUXT_PUBLIC_OPERATOR_CITY`, `NUXT_PUBLIC_OPERATOR_LEGAL_FORM`, `NUXT_PUBLIC_OPERATOR_BUSINESS_ID`, `NUXT_PUBLIC_SITE_URL` and `NUXT_PUBLIC_SUPPORT_EMAIL`. The Impressum and its footer link exist only for visitors from Germany and Austria, based on the `CF-IPCountry` header that the Cloudflare Worker sets from the visitor IP. Update the texts when data handling, retention or providers change.

## Deployment

Production runs on [Cloudflare Containers](https://developers.cloudflare.com/containers/) (Workers Paid plan): the Worker in [`../cloudflare/`](../cloudflare/worker.ts) serves `app.url` (`saidatela.com`, a Worker custom domain) and forwards every request to one container built from the `Dockerfile`.

The [Release](../.github/workflows/deploy.yml) workflow runs automatically on pushes to `master`, including PR merges, except a push that only changes the Android app (`android/**`) or its Play workflow. Those publish the Android app instead and do not redeploy the web app or images. A push that also changes anything else still releases. It typechecks and tests web and admin before deploying the web app with Wrangler and publishing the Docker images below. New runs do not interrupt an active release, but a newer run can replace a pending one. Master runs only release the current `master` tip and cannot be rerun from GitHub Actions, so an older run never rolls production back; start a new run instead (see below). No version bump, release commit or Git tag is created by CI.

To deploy the current remote `master` manually, use **Run workflow** in GitHub Actions or `make deploy` (requires an authenticated GitHub CLI). Pushing a `v{version}` Git tag pointing to a commit on `master` still triggers a versioned release. Android Play tags use the `android-v*` prefix, which does not match `v*` and does not start this workflow. `make deploy-local` deploys only the web app to Cloudflare from your machine (Docker and `wrangler login` required).

The workflow needs these repository secrets (Settings > Secrets and variables > Actions):

- `CLOUDFLARE_API_TOKEN`: API token that can deploy Workers and Containers and manage the `saidatela.com` zone routes (the "Edit Cloudflare Workers" template plus Containers edit).
- `CLOUDFLARE_ACCOUNT_ID`.
- `SDT_INFISICAL_CLIENT_ID`, `SDT_INFISICAL_CLIENT_SECRET` and `SDT_INFISICAL_PROJECT_ID`: stored as Worker secrets and passed to the container, which loads every other secret from Infisical on startup. Any other Worker secret starting with `SDT_` is passed to the container as well.

To use the fallback in the Cloudflare Container, set `CLOUDFLARE_API_TOKEN` in Infisical or as a Worker secret. Use a separate runtime credential, not the GitHub Actions deploy token of the same name.

Release publishes public multi-arch (`linux/amd64`, `linux/arm64`) images to the GitHub Container Registry: `ghcr.io/ramadasnet/saidatela-web` (`web/Dockerfile`) and `ghcr.io/ramadasnet/saidatela-admin` (`admin/Dockerfile`). Master runs tag both images with the full commit SHA and `latest`; version tag runs still publish the version, with `latest` updated for stable versions. Publishing needs only the workflow `GITHUB_TOKEN` with package write access. Both images listen on port 3000 and run with the production settings, so pass the Infisical credentials (or the `SDT_` settings directly) at runtime, for example `docker run -p 3000:3000 -e SDT_infisical_clientId=... -e SDT_infisical_clientSecret=... -e SDT_infisical_projectId=... ghcr.io/ramadasnet/saidatela-admin`. New GHCR packages are private, so set each package to public once in its package settings after its first push.

The admin site runs in [Dokploy](https://dokploy.com) as a Docker application using `ghcr.io/ramadasnet/saidatela-admin:latest` (port 3000), with the Infisical credentials and `SDT_rateLimit_trustProxy=true` in its environment. After publishing the images and deploying the web app, the workflow asks Dokploy to redeploy it when these repository secrets are set:

- `DOKPLOY_URL`: Dokploy base URL, reachable from GitHub Actions, without a trailing slash.
- `DOKPLOY_API_KEY`: Dokploy API key (Settings > Profile > API/CLI).
- `DOKPLOY_ADMIN_APP_ID`: the admin application's `applicationId` (the last segment of its Dokploy URL).

The redeploy is skipped unless both `DOKPLOY_URL` and `DOKPLOY_API_KEY` are set; once they are, a missing `DOKPLOY_ADMIN_APP_ID` fails the job.

The Worker sets `X-Forwarded-For` to the visitor IP and `CF-IPCountry` to its country, and starts the container with `SDT_rateLimit_trustProxy=true`, so only the Cloudflare container trusts it for rate limiting; direct Bun or Docker deployments keep `rateLimit.trustProxy` off unless they sit behind a proxy that overwrites the header. Download links for the `/downloads` page are set in `app.downloads` (`ios` TestFlight invite or App Store link, `android` Google Play link or APK, `windows` installer, `macos` app); they are public values, so they live in `settings.json` (Android defaults to the Google Play listing, while iOS, Windows and macOS default to empty and show "coming soon" until published) or can be set at runtime with `SDT_app_downloads_<platform>` (the page reads them from `GET /api/downloads`).

## Admin site

The staff admin site lives in [`../admin/`](../admin) (`@saidatela/admin`, dev port 3011): a separate Nuxt app that reuses this app's server code and settings, with Google sign-in restricted to the `admin.allowedEmails` staff list. Family data (children, devices, events, the family name) is redacted unless a parent of the family has an active support access consent (`admin.supportAccess.days`), and every consented view and mutation is written to the admin audit log. It is not deployed to Cloudflare: Release publishes the `ghcr.io/ramadasnet/saidatela-admin` image and redeploys it in Dokploy (see [Deployment](#deployment)), which runs on its own server at the configured `admin.url` (`SDT_admin_url` or Infisical `admin_url`). Behind a reverse proxy that overwrites `X-Forwarded-For`, set `SDT_rateLimit_trustProxy=true` so rate limiting sees the visitor IP.

Before the first deploy of the admin site:

- `admin.url` (HTTPS origin) and `admin.allowedEmails` must be non-empty, or the container refuses to start.
- The Google OAuth redirect URI `<admin.url>/api/auth/callback` must be registered on the `admin.google` client, or on the `auth.google` client when the admin has none of its own.
- The Infisical machine identity needs write access to the project, or saving in the settings editor fails. The editor creates and updates secrets through SetMeUp; to remove one (back to the deployment or default value), delete it in Infisical.
- Any old `saidatela-admin` Worker and its custom domain must be deleted manually, then DNS must point the admin hostname at the admin server and its reverse proxy must terminate HTTPS and forward to the container on port 3000; publishing the image does not perform that cutover.

## Scheduled jobs

A Cloudflare Worker (`cron/`) has one cron trigger per distinct expression in `jobs.schedules`. Each trigger calls `POST <app.url>/api/jobs` with `{"cron": "<expression>"}` and the `jobs.secret` bearer token, and the app starts every job scheduled with that expression in the background.

- Change a schedule: edit `jobs.schedules.<job>` (cron, UTC, empty disables), then run `make cron-deploy` (`APP_ENV` defaults to `production`). It deploys the Worker with the triggers, `APP_URL` and `JOBS_SECRET` taken from the settings. Triggers edited on the Cloudflare dashboard must use the same expression as the setting, and are replaced by the next deploy.
- Run a job by hand: `curl -X POST <app.url>/api/jobs -H "Authorization: Bearer <jobs.secret>" -H "Content-Type: application/json" -d '{"job": "promoExpiry"}'`.
- Add a job: write it in `server/domain/jobs/`, register it in `server/domain/jobs/index.ts` and give it a schedule.

| Job           | Purpose                                                                                                                                                                                                                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `aiAdvice`    | Hourly. Generates the weekly AI advice of opted-in families from `ai.advice.time` on `ai.advice.weekday` in their timezone, retrying failed children during that day. Turns the toggle off for plans without `aiAdvice`, and (with a notification) after `ai.advice.inactiveWeeks` since the first suggested change nobody acted on. |
| `promoExpiry` | After `promo.endsAt`, moves families without a subscription back to Free: prunes schedules, syncs devices and notifies the parents once. A family is retried when that work fails, and a subscription saved before the prune keeps its schedules.                                                                                    |

Plan limits are also enforced on read: devices beyond the plan (first children and first paired devices, earliest created) receive a state that restricts nothing.

## Layout

- `app/` - pages, layouts, components, stores (Pinia) and composables of the dashboard and the public site.
- `server/api/` - HTTP routes. `server/api/device/` is the device API described in `../docs/device-api.md`.
- `server/domain/` - business logic: auth, family and plans, children configuration, devices (pairing, state, protection, commands, push), usage, events, billing, mail.
- `server/data/` - D1 schema, SQL access and row mapping.
- `shared/` - types and pure rules (time zones, effective daily limits, holiday mode, schedules) shared by server, client and tests.
- `tests/` - `bun test` unit tests.

## Translations

The website, the dashboard, emails, notifications and API errors are translated without an i18n library. Supported languages are listed in `shared/i18n/index.ts` (`locales`: `en`, `pt-BR`, `de`); English is the fallback.

- Dictionaries: `shared/i18n/<locale>/` with one file per area: `common` (shared words, relative times), `site` (public pages), `dashboard`, `server` (API errors, emails, notifications). English defines the keys; other languages are typed against it, so a missing or extra key fails `bun run typecheck`, and `tests/i18n.test.ts` checks that placeholders match.
- Texts use `{name}` placeholders. Count dependent texts are objects with plural categories (`{one: "...", other: "..."}`) chosen by `Intl.PluralRules` from the `count` parameter.
- Choosing the language: `?lang=<locale>` (also used by the `hreflang` links), then the `sdt_locale` cookie set by the language selector in the footer and the account page, then `Accept-Language`. A signed-in parent's choice is saved in the account (`PATCH /api/account {locale}`) and restored at login; emails to that parent use it.
- Client code uses `useI18n()` (`t`, `locale`, `setLocale` and date, time, duration and price formatters). Server code uses `tr()` and `localizedError()` from `server/utils/i18n.ts`, which read the request language through Nitro's async context. Errors keep an English `statusMessage` and put the translated text in `message`.
- Notifications store translation keys and parameters (`notifications.i18n`) and are rendered in the reader's language when listed.
- MCP tools and responses stay in English.

To add a language: add it to `locales` and `localeNames` in `shared/i18n/index.ts` (plus `matchLocale` aliases if needed) and to `messageLoaders`, copy `shared/i18n/en/` to `shared/i18n/<locale>/` and translate it, register it in `server/utils/i18n.ts`, then add the Android resources (`android/app/src/main/res/values-<lang>/strings.xml` and `res/xml/locales_config.xml`) and the iOS `<lang>.lproj` strings (see the app READMEs).

## Parent API

All routes require the parent session unless noted. The dashboard sends it as a cookie; `/api/mcp` instead takes an OAuth 2.1 `Authorization: Bearer` access token issued for it (see below). Responses are JSON.

| Route                                                                                                                                                                                                      | Purpose                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/me`                                                                                                                                                                                              | Current parent (public)                                                                                                                                                                                                                                                  |
| `GET/PATCH /api/account` · `DELETE /api/account/mcp-connections/:id`                                                                                                                                       | Account preferences (language, units, `supportAccess` consent for support to view family data), the MCP endpoint and its connections; delete revokes one                                                                                                                 |
| `POST /api/mcp`                                                                                                                                                                                            | MCP tools for the parent behind the OAuth bearer token. Max plan only; losing the plan revokes every connection                                                                                                                                                          |
| `GET /api/oauth/authorize` · `POST /api/oauth/{register,token,revoke}` · `GET/POST /api/oauth/requests/:token`                                                                                             | OAuth 2.1 authorization server for MCP clients (DCR, PKCE, rotating refresh tokens, revocation) and the pending consent request shown on `/authorize` (dashboard session)                                                                                                |
| `GET /.well-known/oauth-{protected-resource,authorization-server}`                                                                                                                                         | RFC 9728 and RFC 8414 metadata so MCP clients discover the flow                                                                                                                                                                                                          |
| `GET /api/auth/{google,microsoft,apple}` · `GET /api/auth/providers` · `POST /api/auth/magic-link` · `POST /api/auth/logout`                                                                               | Authentication                                                                                                                                                                                                                                                           |
| `GET/PATCH /api/family` · `POST /api/family/invites` · `DELETE /api/family/invites/:id` · `POST /api/family/invites/accept` · `DELETE /api/family/members/:id`                                             | Family settings (including the `aiAdvice` toggle) and linked parents                                                                                                                                                                                                     |
| `GET /api/family/recommendations` · `POST /api/children/:id/recommendations/actions/:actionId/apply`                                                                                                       | Latest weekly AI advice of each child; apply one suggested change (Max plan only)                                                                                                                                                                                        |
| `GET/POST /api/children` · `GET/PATCH/DELETE /api/children/:id`                                                                                                                                            | Children and their configuration (`config` accepts partial sections)                                                                                                                                                                                                     |
| `POST /api/children/:id/extra-time` · `GET /api/children/:id/usage` · `GET /api/children/:id/events` · `POST /api/children/:id/devices`                                                                    | Screen time, history, timeline, device registration                                                                                                                                                                                                                      |
| `GET /api/devices` · `GET/PATCH/DELETE /api/devices/:id` · `POST /api/devices/:id/{pairing-code,locate,unlock-code,reactivate}`                                                                            | Devices                                                                                                                                                                                                                                                                  |
| `GET /api/notifications` · `POST /api/notifications/read`                                                                                                                                                  | Dashboard notifications, newest first (`limit`, `before` for paging); `read` marks all or the given `ids`. The bell shows up to 3 unread ones, `/dashboard/notifications` lists all. Read ones are deleted 60 days after being read, unread ones 180 days after creation |
| `GET /api/plans` · `POST /api/billing/checkout` · `POST /api/billing/portal` · `POST /api/billing/downgrade` · `POST /api/billing/reactivate` · `POST /api/webhooks/stripe` (no session, Stripe signature) | Plans and billing; downgrade schedules the Stripe cancellation at the period end, reactivate undoes it                                                                                                                                                                   |
| `GET /api/health` · `GET /api/ready`                                                                                                                                                                       | Probes                                                                                                                                                                                                                                                                   |

`POST /api/mcp` is a stateless MCP server (JSON-RPC over POST) whose tools mirror the whole parent API: `get_family`, `update_family`, `invite_parent`, `cancel_invite`, `remove_parent`, `list_children`, `get_child`, `create_child`, `update_child`, `delete_child`, `update_child_config`, `grant_extra_time`, `get_timeline`, `list_notifications`, `mark_notifications_read`, `list_time_requests`, `approve_time_request`, `deny_time_request`, `list_devices`, `get_device`, `add_device`, `update_device`, `delete_device`, `new_pairing_code`, `locate_device`, `get_guardian_code`, `reactivate_device`, `get_checkout_link` and `get_billing_portal_link`, plus the screen time answers `get_screen_time` and `get_app_usage` and the rule shortcuts `block_app` and `allow_all_apps`. Children, devices, parents and invites are identified by the names and emails the parent uses; owner-only actions (invites, removing parents, billing) fail for other parents. It needs the Max plan (`plans.*.mcp`).

### MCP authorization

`/api/mcp` is an OAuth 2.1 protected resource and the app is its own authorization server (MCP authorization spec 2025-11-25). An MCP client that calls the endpoint without a token gets a 401 with a `WWW-Authenticate` challenge pointing to `/.well-known/oauth-protected-resource/api/mcp` (RFC 9728), which names this app as the authorization server; `/.well-known/oauth-authorization-server` (RFC 8414) advertises the endpoints. Clients register through Dynamic Client Registration (`POST /api/oauth/register`, RFC 7591) or a Client ID Metadata Document (an https `client_id` fetched server-side with private-network SSRF guards and cached `auth.mcp.clientMetadataHours`).

`GET /api/oauth/authorize` validates the request (registered redirect URIs, PKCE `S256`, the `resource` indicator) and lands the parent's browser on `/authorize`: the consent page, behind the normal login (social providers or magic link — an anonymous visitor detours through `/login` and returns). Approving issues a single-use code the client exchanges at `POST /api/oauth/token` for an access token (`auth.mcp.accessTokenMinutes`, 60 by default) and a rotating refresh token (`auth.mcp.refreshTokenDays`, sliding 90 days: a connection only expires after that many idle days). `POST /api/oauth/revoke` (RFC 7009) drops a connection; the account page lists the parent's connections and can revoke each one. Losing the Max plan revokes every connection of the family.
