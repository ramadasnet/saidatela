# Saidatela device API

Contract between the child apps (Android, iOS, Windows, macOS) and the Saidatela web server. This document is the source of truth: the server implementation in `web/server/api/device/` and the clients in `android/`, `ios/`, `windows/` and `macos/` must follow it.

## Conventions

- Base URL: configurable per environment. The pairing QR code embeds it, so the app never hard-codes a server address (a default can ship in the app settings).
- All bodies are JSON. All timestamps are ISO 8601 UTC strings (`2026-09-16T19:00:00.000Z`).
- Local dates are `YYYY-MM-DD`, local clock times are `HH:MM` (24h). Both are always expressed in the family `timezone` (IANA name) returned in the device state. Clients must compute "today" and clock windows using that timezone, not the device timezone.
- Weekdays are the strings `mon`, `tue`, `wed`, `thu`, `fri`, `sat`, `sun`.
- App identifiers (`appId`) are Android package names (`com.example.app`), iOS bundle identifiers when known, lowercase Windows executable names (`chrome.exe`) or macOS bundle identifiers (`com.apple.Safari`). iOS Screen Time tokens are opaque and never leave the device, see [iOS notes](#ios-notes).
- Authentication: after pairing, every request sends `Authorization: Bearer <deviceToken>`. The token is a random 48 byte base64url string, stored securely on the device (Android Keystore backed EncryptedSharedPreferences / iOS Keychain).
- Errors use standard HTTP codes with a JSON body `{"statusCode": 403, "statusMessage": "Invalid or expired pairing code", "message": "Ungültiger oder abgelaufener Kopplungscode"}`. `statusMessage` is always English (HTTP reason phrases are ASCII); `message` is the same text translated into the language the app asked for, and is the one to show to the user.
- Language: apps send `Accept-Language` with the device languages (for example `pt-BR, en;q=0.8`). The server answers in English, Brazilian Portuguese or German, and falls back to English. Push messages are data only, so the apps localize every text they display themselves.
    - `401` on any authenticated call means the device was revoked or unlinked by the parent. The app must stop enforcing, clear its token and return to the pairing screen.
    - `409` on pairing means the code was already used.
    - `429` means the client should back off (retry after the `Retry-After` header, in seconds).

## Rate limits

Abuse-prone endpoints are throttled per client IP and per target (pairing code, device, child or email address) and answer `429` with a `Retry-After` header (seconds) when exceeded. The limits are configured server side (`rateLimit` settings) and cover `POST /api/device/pair`, `POST /api/device/time-request`, `POST /api/auth/magic-link` and the dashboard one-time code endpoints. Clients must treat `429` like any other back-off signal and retry only after the header's delay. By default the client IP is the direct connection address; `X-Forwarded-For` is only honored when `rateLimit.trustProxy` is enabled (deployments behind a sanitizing proxy).

## Pairing

The parent creates a device in the dashboard and receives a 10 character code (uppercase letters and digits, without `0 O 1 I`), valid for a limited time (default 30 minutes, configurable server side). The dashboard also renders it as a QR code with this payload:

```
saidatela://pair?code=ABCDEFGHJK&api=https://saidatela.com
```

`api` is the server origin the app must use for all requests.

### `POST /api/device/pair`

No auth. Body:

```json
{
    "code": "ABCDEFGHJK",
    "platform": "android",
    "name": "Pixel 8",
    "model": "Google Pixel 8",
    "osVersion": "15",
    "appVersion": "0.0.1",
    "pushToken": "fcm-token-optional"
}
```

`platform` is `android`, `ios` or `windows`. Response `201`:

```json
{
    "deviceToken": "…",
    "state": {"…": "see Device state below"}
}
```

The state returned on pairing already carries the `guardianCode` parameters, so the device can verify [guardian codes](#guardian-codes) offline right away. There is no PIN to set up.

## Device state

Returned by `GET /api/device/state` and by every `POST /api/device/heartbeat`. The client keeps the latest copy on disk so enforcement works offline.

```json
{
    "revision": "2026-09-16T18:22:10.000Z",
    "serverTime": "2026-09-16T19:00:00.000Z",
    "timezone": "Europe/Berlin",
    "device": {"id": "66f…", "name": "Pixel 8", "platform": "android", "childId": "66e…", "childName": "Lucas"},
    "protection": {
        "active": true,
        "disabledAt": null,
        "disabledBy": null,
        "reactivateAt": null
    },
    "restricted": true,
    "allowance": {
        "date": "2026-09-16",
        "dailyLimitSeconds": 7200,
        "extraSeconds": 600,
        "usedSeconds": 3400,
        "remainingSeconds": 4400,
        "holiday": false
    },
    "window": {"start": "08:00", "end": "21:00"},
    "config": {
        "privacyMode": false,
        "autoLocation": true,
        "dailyLimitMinutes": {"mon": 120, "tue": 120, "wed": 120, "thu": 120, "fri": 180, "sat": 240, "sun": 240},
        "windows": {
            "mon": {"start": "08:00", "end": "21:00"},
            "tue": null,
            "wed": {"start": "08:00", "end": "21:00"},
            "thu": {"start": "08:00", "end": "21:00"},
            "fri": {"start": "08:00", "end": "22:00"},
            "sat": {"start": "09:00", "end": "22:00"},
            "sun": {"start": "09:00", "end": "21:00"}
        },
        "holiday": {
            "enabled": true,
            "startDate": "2026-12-20",
            "endDate": "2027-01-06",
            "dailyLimitMinutes": 300,
            "window": {"start": "09:00", "end": "22:30"}
        },
        "apps": [
            {"appId": "com.whatsapp", "policy": "allow_always"},
            {"appId": "com.zhiliaoapp.musically", "policy": "block"}
        ],
        "system": {"settingsBlocked": false, "storeBlocked": true},
        "nextDns": {"enabled": true, "code": "abc123"},
        "bonuses": {"count": 5, "period": "month", "minutes": 30, "maxPerDay": 2, "timeRequests": true},
        "extraTimePresets": [10, 20, 30, 45, 60],
        "appUsedAfterSeconds": 300,
        "schedules": [
            {"id": "sch_1", "name": "Homework", "days": ["mon", "tue", "wed", "thu", "fri"], "start": "15:00", "end": "17:00", "action": "allow_only", "apps": ["com.google.android.apps.classroom"]},
            {"id": "sch_2", "name": "Night", "days": ["sun"], "start": "20:00", "end": "21:00", "action": "block_all", "apps": []}
        ]
    },
    "commands": [{"id": "cmd_1", "type": "locate", "payload": {}, "createdAt": "2026-09-16T18:59:00.000Z"}],
    "allowAllAppsUntil": null,
    "forceBlocked": false,
    "forceBlockedUntil": null,
    "bonuses": {"count": 5, "period": "month", "minutes": 30, "maxPerDay": 2, "timeRequests": true, "periodStart": "2026-09-01", "periodEnd": "2026-09-30", "usedInPeriod": 3, "usedToday": 1, "remaining": 2, "availableToday": 1},
    "guardianCode": {"secret": "MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTI", "digits": 8, "periodSeconds": 60, "toleranceSteps": 3}
}
```

Field semantics:

- `revision` changes whenever the parent edits anything about this child or device. Clients may use it to detect configuration changes.
- `protection`: server side view. `disabledBy` is `code` (a [guardian code](#guardian-codes) was entered on the device). When `reactivateAt` is set, the client re-enables protection at that instant even if offline. Pauses always carry a `reactivateAt`; a `null` value only appears on legacy pauses and means protection stays off until the parent or the device re-enables it.
- `restricted` is `false` when the family plan does not cover this device (beyond the first `children` children, or the first `devicesPerChild` paired devices of a child, earliest created first). The client must then enforce nothing at all — including locally held block selections such as iOS Screen Time tokens — while staying paired and sending heartbeats. `config` still carries a rule set that restricts nothing, and the saved child rules are enforced again as soon as the plan covers the device (for example after an upgrade).
- `allowance` is the effective value for **today** in the family timezone, already resolved for holiday mode. `dailyLimitSeconds: null` means unlimited. `usedSeconds` is the total across **all** devices of the child, which is how screen time stays in sync between devices. `remainingSeconds` is `max(0, dailyLimitSeconds + extraSeconds - usedSeconds)` or `null` when unlimited.
- `window` is the effective allowed time of day for today (holiday aware). `null` means the device can be used at any time. Outside the window the device is completely blocked (only `allow_always` apps are **not** exempt: the time of day restriction always applies).
- `config` is the full weekly configuration, so the client can enforce offline across midnight and on following days. A `null` weekday limit means unlimited, a `null` weekday window means unrestricted.
- A device the family plan does not cover receives `restricted: false` plus a config that restricts nothing: no limits, windows, app policies, system blocks, NextDNS or schedules. It stays paired and keeps sending heartbeats.
- `config.extraTimePresets` is the configured set of minute amounts accepted by `POST /api/device/time-request`. Clients must use this array for the blocked-screen choices rather than hard-coding values.
- `config.appUsedAfterSeconds` is the continuous foreground time needed for Android's `app_used` timeline event. Older servers omit it; Android falls back to 300 seconds.
- `config.apps` lists only apps with a non default policy. Anything not listed follows the default policy (allowed while the child still has allowance and is inside the window).
    - `allow_always`: usable even when the allowance is exhausted. Time of day windows and `block_all` schedules still apply.
    - `block`: must never open. If detected in the foreground it must be closed immediately and the block screen shown.
- `config.system`: `settingsBlocked` blocks the OS Settings app, `storeBlocked` blocks Play Store / App Store.
- `config.nextDns`: when enabled, use the NextDNS encrypted endpoint for the given code (`https://dns.nextdns.io/<code>` for DoH, `<code>.dns.nextdns.io` for DoT). On Android, the guardian configures Private DNS. When disabled or `null`, remove any client-managed DNS override; on Android the guardian must remove the Private DNS hostname.
- `config.bonuses`: the [time bonuses](#time-bonuses) the guardians configured, or `null` when the child has none.
- `config.autoLocation` is true only when the effective plan (Plus or Max) allows automatic tracking and privacy mode is off. Clients must start/stop automatic collection on every state using this flag. Free accounts retain manual requests but cannot automatically track location.
- `config.privacyMode` defaults to false. When true, clients must stop automatic location collection (not merely uploads) and should not send Wi-Fi, VPN or `setting_changed` events. Manual locate commands still work. The server stores only device pairing/removal, protection pause/restart and extra-time/bonus events in the timeline; notifications and emails are unaffected. This setting applies even to devices not covered by the plan.
- `config.schedules`: while a schedule is active (weekday in `days` and current time within `start`-`end`), `block_all` blocks every app, `allow_only` allows only the listed `apps` (still consuming allowance). Schedules override `allow_always` policies, but an app with the `block` policy stays blocked even when listed in an `allow_only` schedule, and schedules never override the time of day window. The numbered precedence list below is authoritative.
- `config.locationSchedules`: an optional array of `{id, name, days, start, end, latitude, longitude, radiusMeters}`, defaulting to empty. Only covered Android and iOS devices on Max receive rules. Each active rule requires the device to be inside its area; overnight rules use the weekday on which they start. Use a device-local fix less than 60 seconds old. Its horizontal accuracy must be positive, no greater than 100 m or half the rule radius, and its distance to the center plus that accuracy must be within the radius. Missing, stale or insufficiently accurate fixes fail closed. Privacy mode stops location collection for enforcement, so active location schedules fail closed until privacy mode is turned off and the device has a usable fix. Enforcement does not upload fixes.
- `allowAllAppsUntil`: ISO instant, or `null`. `config` is always the real child rules, including while this window is open. Until the instant, clients lift `block` app policies, schedules and `storeBlocked`, and clients that keep their own block selections (iOS Screen Time tokens) skip those selections. `settingsBlocked`, the daily limit and the time-of-day window still apply. When the instant passes, the device enforces the cached `config` again without waiting for the next refresh, including while offline.
- `forceBlocked` / `forceBlockedUntil`: manual guardian block override for this device. While `forceBlocked` is `true` and `forceBlockedUntil` is `null` or still in the future, clients block the whole device immediately (same level as outside `window`, including `allow_always` apps). When `forceBlockedUntil` passes (the start of the next planned schedule), clients lift the manual block offline and evaluate the cached `config` normally.
- `bonuses`: live [time bonus](#time-bonuses) counters for the child (all devices), or `null` when the child has no bonuses (or the device is not `restricted`). `periodStart` / `periodEnd` are the local dates of the current week (Monday to Sunday) or calendar month. `remaining` = `max(0, count - usedInPeriod)`, `availableToday` = `max(0, min(remaining, maxPerDay - usedToday))`.
- `guardianCode`: parameters to verify [guardian codes](#guardian-codes) offline. `secret` is base64url (no padding) and changes whenever the device is paired again. Keep it private (app sandbox, service-only files); never show or log it.
- `commands`: pending commands for this device. Acknowledge each one with `POST /api/device/commands/{id}/ack` once handled. Types:
    - `locate`: report the current location with `POST /api/device/location` as soon as possible.
    - `sync`: configuration changed, the state in this response is already current, just acknowledge.
    - `extra_time`: payload `{"minutes": 30}`. Show the child a notification with the amount given. The new allowance is already reflected in `allowance.extraSeconds`.
    - `reactivate`: payload `{}`. The parent asked to re-enable protection immediately.

### Enforcement precedence (both platforms)

`restricted == false` (the plan does not cover the device) overrides everything below: enforce nothing, including locally held block selections, but keep sending heartbeats.

1. Protection disabled (`protection.active == false`) → enforce nothing, but keep sending heartbeats.
2. Manual force-block active (`forceBlocked == true` and `forceBlockedUntil` is `null` or in the future) → block everything (block screen), including `allow_always` apps.
3. Outside `window` → block everything (block screen), including `allow_always` apps.
4. Active `block_all` schedule → block everything.
5. App policy `block` → block that app.
6. Active `allow_only` schedule → block every app not in its list.
   Active location schedule with no proof the device is inside → block every app not marked `allow_always` on Android and iOS. This does not override any existing restriction or grant screen time.
7. `system.settingsBlocked` / `system.storeBlocked` → block those system apps.
8. Allowance exhausted (`remainingSeconds == 0`) → block every app not marked `allow_always`.
9. Otherwise allowed. Time spent in the foreground with the screen on counts as used time, except while an `allow_always` app is in front.

While `allowAllAppsUntil` is still in the future, skip steps 4, 5 and 6, and do not apply `storeBlocked`. Steps 2, 3, `settingsBlocked` and step 8 still apply. After that instant, evaluate the cached `config` in full.

Child notifications the app must show locally:

- Remaining allowance drops below 15 minutes and below 5 minutes (once each per day).
- Device will lock because the window ends in less than 15 minutes and less than 5 minutes (once each per day).
- Extra time received (the `extra_time` command).

## Heartbeat

### `POST /api/device/heartbeat`

Send every 60 seconds while the screen is on, at least every 15 minutes while idle, immediately after receiving a push, and whenever local usage crosses a minute boundary while the child is close to the limit. Body (all fields except `date` and `usedSecondsToday` are optional):

```json
{
    "date": "2026-09-16",
    "usedSecondsToday": 1260,
    "foregroundApp": "com.whatsapp",
    "batteryLevel": 74,
    "network": {"type": "wifi", "ssid": "Home"},
    "vpn": {"active": false, "name": null},
    "protection": {"active": true, "reactivateAt": null},
    "appVersion": "0.0.1",
    "osVersion": "15",
    "appUsage": [{"appId": "com.whatsapp", "usedSeconds": 600}]
}
```

`usedSecondsToday` is the total this device has counted for `date`, not a delta. The server keeps the maximum value reported per device per day and sums all devices of the child. Reports are clamped to the seconds that have actually elapsed in the family day so a single faulty report can never advance the day total beyond a plausible maximum. When the family day rolls over the client resets its counter to `0` and starts sending the new `date`. The `protection` field is the state the device is actually enforcing and is applied to the server side protection state (it converges for example after an offline guardian code unlock whose `POST /api/device/protection` call never arrived).

`appUsage` is optional. Each entry is the running total of foreground seconds this device has counted for that `appId` on `date`, not a delta. The server keeps the maximum per device, app and day. Parents can ask an MCP client how long a child spent in an app; that answer is the sum of these totals. Omit the field when the client does not track per-app time. Android must include `appUsageChildId` (the `device.childId` under which the totals were collected); the server ignores the app totals if the current assignment does not match.

`missingPermissions` is optional. It lists the stable ids of the permissions the device is currently missing (Android: `usage_access`, `accessibility`, `overlay`, `device_admin`, `notifications`, `location`, `background_location`, `battery`; iOS: `screen_time`, `notifications`, `location`, `background_location`, `next_dns`; Windows: `location`, `notifications`, plus `standard_account` when the child session is an administrator; macOS: `notifications`, `location`, `next_dns`, `background_service` when the guard daemon is not approved, plus `standard_account` for administrator accounts). The server still accepts the legacy Android id `vpn`. The dashboard warns about degraded features from this list. An empty array clears the report; omitting the field keeps the last known one, so lightweight heartbeat senders (like the iOS monitor extension) must leave it out entirely.

`network.wifiAwaySince` is optional on Android off-Wi-Fi heartbeats: the first observation of a confirmed Wi-Fi loss, in Unix milliseconds. Other clients continue to use the time of the first off-Wi-Fi heartbeat.

`dnsMode` is optional and reported by Android: `private_dns` for the configured NextDNS profile in Android Private DNS, or `none` when it is not detected. Older app versions report `vpn` while they still use the removed Saidatela DNS tunnel; current clients never send it. When NextDNS is enabled and a plan-covered active Android device reports anything other than `private_dns` (including `vpn` and a missing `dnsMode`), the dashboard recommends Private DNS on Android 9 or later (or unknown OS versions) and shows an unsupported-OS notice on older Android versions. After NextDNS is turned off, it warns to remove Private DNS for all Android devices regardless of the reported `dnsMode`.

Response `200`: the full [device state](#device-state).

## Events

### `POST /api/device/events`

Batch of timeline events, sent as they happen (or queued while offline). Body:

```json
{
    "events": [
        {"type": "wifi_connected", "at": "2026-09-16T18:00:00.000Z", "data": {"ssid": "Home"}},
        {"type": "vpn_connected", "at": "2026-09-16T18:05:00.000Z", "data": {"name": "ProtonVPN"}},
        {"type": "protection_disabled", "at": "2026-09-16T18:10:00.000Z", "data": {"method": "code", "reactivateAt": "2026-09-16T19:10:00.000Z"}},
        {"type": "protection_enabled", "at": "2026-09-16T19:10:00.000Z", "data": {"method": "auto"}}
    ]
}
```

Rules:

- `wifi_connected`: clients report when connecting to a **different** SSID than the last one reported. Android also reports a reconnection to the same SSID after the device lost Wi-Fi (its default network stopped being Wi-Fi). The server deduplicates these reports against the last SSID it recorded. After a recorded `wifi_disconnected`, the first connection at or after the outage is recorded once, even to the same SSID, whether the client report or the next heartbeat on that SSID arrives first.
- `wifi_disconnected`: the server timestamps this at the first off-Wi-Fi heartbeat (or the original loss time reported by Android) once the threshold in `devices.timeline.wifiDisconnectAfterSeconds` (default 300) is confirmed. An off-Wi-Fi heartbeat can confirm it, as can a same-SSID `wifi_connected` report whose `at` shows the device was away that long. A heartbeat back on Wi-Fi never confirms it, since it may arrive long after the reconnection. When the threshold is positive, brief same-network outages don't create an event.
- `vpn_connected`: whenever a third-party VPN becomes active.
- `protection_disabled` / `protection_enabled`: the server records these itself when it handles `/api/device/protection` (and the heartbeat `protection` report), so clients must **not** send them for code, auto or manual transitions. Clients only send `protection_disabled` for **tampering** they detect, with `data.method` set to `device_admin_removed` (Android device administrator deactivated), `accessibility_disabled` (Android accessibility service turned off) `authorization_revoked` (iOS Screen Time authorization revoked) or `service_stopped` (Windows Saidatela service stopped, macOS guard daemon turned off). The server notifies the parents dashboard for these.
- `app_installed` events are generated **by the server** when `PUT /api/device/apps` reports an app that was not in the previous list. Clients must not send them.
- Android reports `app_used` once when an uninterrupted foreground session exceeds `config.appUsedAfterSeconds`, with `data: {"appId":"com.whatsapp","name":"WhatsApp"}`. This threshold does not change app usage totals. Both are suppressed in privacy mode.
- `bonus_used` events are generated **by the server** when `POST /api/device/bonus` succeeds. Clients must not send them.
- `app_blocked` and `apps_allowed` events are generated **by the server** when a parent blocks an app or allows all apps through MCP. Clients must not send them.
- `privacy_mode_changed` events are generated **by the server** when a parent turns privacy mode on or off. Clients must not send them.
- `setting_changed`: a device setting was turned on or off, with `data: {"setting": "location" | "wifi" | "mobile_data", "state": "on" | "off"}`. Android reports location services, Wi-Fi and mobile data. Clients send it only when the state differs from the last one they saw (the first read only sets the baseline) and never in privacy mode.
- `battery_low` events are generated **by the server** when a heartbeat's `batteryLevel` drops to or below `devices.batteryLowPercent` (default 10) from above it in the previous heartbeat, with `data: {"level": 9}`. Clients must not send them.
- `permission_removed` events are generated **by the server** for each id that appears in a heartbeat's `missingPermissions` but was not in the previous report, with `data: {"permission": "location"}`. Nothing is derived without a previous report. Android `device_admin` and `accessibility` are skipped because the client already reports them as `protection_disabled` tampering.

Response `202` `{"accepted": 4}`.

## Installed apps

### `PUT /api/device/apps`

Full replacement of the list of user visible apps installed on the device. Send after pairing, again with a full scan once the protection setup is finished, whenever a package is added or removed, and at least once a day. Android lists every app with a launcher entry, preinstalled ones included (Chrome, YouTube...), plus the Settings app and the stores.

```json
{"apps": [{"appId": "com.whatsapp", "name": "WhatsApp", "version": "2.26.1"}]}
```

Response `200` `{"count": 41, "installed": ["com.new.app"]}`. The dashboard uses this list so parents can choose app policies and schedule allow lists.

## Location

### `POST /api/device/location`

```json
{"latitude": 52.52, "longitude": 13.405, "accuracyMeters": 12.5, "at": "2026-09-16T19:00:00.000Z", "trigger": "manual", "address": "Example Street 12, Berlin"}
```

Response `200` `{"ok": true}`. Optional `trigger` is `"manual"` for a locate command or `"auto"` for background updates. Legacy reports without a trigger are manual only while a location request is at most 10 minutes old; otherwise they are auto. An accepted manual report clears the outstanding request, independently of command acknowledgement, updates the map and bypasses movement and time limits.

Future fix times (`at`) are capped to server receipt time; absent times use server receipt time. A previously stored location with a future fix time is not authoritative for freshness or movement, so correcting a device clock does not prevent later reports (the automatic quota still applies). Both manual and automatic reports older than an authoritative stored location's fix time return `200` `{"ok": true, "ignored": true, "reason": "stale"}` without changing the map, pending request, automatic quota or timeline; do not retry them. Clients must not change their movement baseline when any manual or automatic response has `ignored: true`. Coordinates are saved atomically before reverse geocoding. A resolved address is attached to the map only if the stored fix still has the same time and coordinates, so a slow provider cannot overwrite a newer location. Accepted reports retain their own address and coordinates in the timeline even if a newer fix arrives during geocoding.

Optional `address` is trimmed and limited to 200 characters. Clients should supply street name, number and city using free on-device reverse geocoding when supported. If absent or empty, the server tries Mapbox v6 reverse geocoding, then Google Geocoding API; unconfigured providers are skipped. Each request times out after 4 seconds. Failures never reject a location report. The address is stored in `lastLocation.address` and `location_updated.data.address` and displayed in the timeline and map. Latitude, longitude and accuracy remain stored alongside the address in both `lastLocation` and the event data; the address never replaces coordinates. Configure `mapbox.token` and optional `google.geocoding.apiKey` in server settings. Provider usage may incur costs under their respective plans.

Automatic reports require Plus or Max; Free reports return `200` `{"ok": true, "ignored": true, "reason": "plan"}` before geocoding. Automatic reports are accepted at most once per 5 minutes per device (server receipt time), only when the distance from the last accepted location is greater than `max(100 metres, previous accuracyMeters + new accuracyMeters)`. The first fix needs no movement comparison. Manual fixes do not consume the automatic quota. Ignored auto reports return `200` `{"ok": true, "ignored": true, "reason": "privacy_mode"}` (or `"throttled"` / `"not_moved"`); do not retry them. They do not update the map or timeline. Accepted reports record `location_updated` with `data.trigger` (`auto` or `manual`); privacy mode suppresses both timeline entries but still permits manual map updates.

Clients must apply the same five-minute and movement limits before uploading, using low-power OS significant-change/passive/fused balanced-power location APIs. Avoid continuous GPS, short polling and wake locks; suspend automatic subscriptions in privacy mode. Acquire a fresh one-shot fix for manual requests regardless of the automatic quota.

## Push token

### `POST /api/device/push-token`

```json
{"token": "fcm-registration-token", "provider": "fcm"}
```

Push notifications are delivery hints only: the data message is `{"type": "sync"}` (or `locate`, `extra_time`, `reactivate`), and the client must always fetch or heartbeat to get the authoritative state.

## Deactivation

Protection can only be paused on the device with a guardian code. There is no static PIN and no online-only code.

### Guardian codes

A guardian code is a time based one time password (TOTP, [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)) that the parent reads from the dashboard (`POST /api/devices/{id}/unlock-code`) and types on the device. The device verifies it **offline** with the `guardianCode` parameters of the device state:

1. `key` = base64url decode of `secret`; `counter` = `floor(unixSeconds / periodSeconds)` as an 8 byte big endian integer.
2. `hash` = HMAC-SHA256(`key`, `counter`); `offset` = `hash[31] & 0x0f`.
3. `value` = `((hash[offset] & 0x7f) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3]`.
4. `code` = `value mod 10^digits`, left padded with zeros to `digits` characters.

The device strips spaces and dashes from the input and accepts it when it matches the code of any counter in `[current - toleranceSteps, current + toleranceSteps]` (compare in constant time) that is **greater** than the last accepted counter. It then stores the matched counter so a code can never be used twice. Test vectors (RFC 6238 SHA-256, `secret` `MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTI`, 8 digits): with `periodSeconds` 30, unix time `59` → `46119246`, `1111111109` → `68084774`, `2000000000` → `90698825`; with `periodSeconds` 60, `59` → `18920136`, `1234567890` → `16450756`.

### Pausing: `POST /api/device/protection`

Entering a valid guardian code pauses protection immediately, even offline. The parent must choose when protection resumes: `10`, `60` or `1440` minutes (there is no "never" option). The device then reports:

```json
{"active": false, "method": "code", "reactivateAfterMinutes": 60}
```

The server records the `protection_disabled` event and sets `reactivateAt`. When the device re-enables protection (timer expired or manual action), send:

```json
{"active": true, "method": "auto"}
```

with `method` being `auto` (timer) or `manual`. Response `200` `{"protection": {…}}`. If the device is offline, queue the call and retry; enforcement decisions are always taken locally.

## Commands acknowledgement

### `POST /api/device/commands/{id}/ack`

Body `{"result": "ok"}` or `{"result": "failed", "error": "Location permission denied"}`. Response `200` `{"ok": true}`.

## Extra-time requests

When the allowance is exhausted the block screen offers "Ask parents for more time" (only for the
`TIME_UP` / `timeUp` reason). The child picks one of the `extraTimePresets` amounts (10/20/30/45/60
minutes by default) and the app calls:

### `POST /api/device/time-request`

Body `{"minutes": 30}`. `400` when the amount is not a configured preset. `403` when the family's plan does not cover the device. `409` when the child has [time bonuses](#time-bonuses) and either the guardians turned requests off (`bonuses.timeRequests` is `false`) or every bonus of the current period is used. When a pending request for
today already exists the server returns it with `200` instead of creating (and emailing) a duplicate. Expired
requests are returned with `status: "expired"` and no longer prevent creating a new request.
Otherwise `201` with the request summary:

```json
{"id": "66f…", "childId": "66e…", "deviceId": "66d…", "date": "2026-09-16", "minutes": 30, "status": "pending", "createdAt": "2026-09-16T19:00:00.000Z"}
```

Creating a request records a `time_requested` timeline event, shows a dashboard notification and emails
**every** parent of the family. The email contains two one-click links:

```
https://<app>/api/time-requests/verify?token=<secret>&decision=approve
https://<app>/api/time-requests/verify?token=<secret>&decision=deny
```

Clicking a link decides the request **exactly once** (atomic `pending` → `approved` / `denied`) and
redirects to `/dashboard?timeRequest=<outcome>` where the dashboard shows a banner. Outcomes are
`approved`, `denied`, `already-approved`, `already-denied`, `expired` and `invalid`: the second parent
clicking later only sees "already approved/denied". Approving grants the minutes through the normal
extra-time path (`extra_time` event + `extra_time` command), each emitted **exactly once** even when
the approval is retried; denying only records `time_request_decided`.
Requests expire after `screenTime.timeRequestExpiryMinutes` (default 180) and at the family day rollover.

### `GET /api/device/time-requests/current`

Returns `{"request": {…} | null}` with the latest request of today, so the block screen can show
"Request sent, waiting for parents" and poll until it is decided. Approval itself arrives through the
normal `extra_time` command on the next heartbeat; clients must keep heartbeating while blocked.

Parent dashboard APIs (session auth): `GET /api/time-requests?childId=&status=pending`,
`POST /api/time-requests/{id}/approve` and `POST /api/time-requests/{id}/deny` (`409` when already decided).

## Time bonuses

Guardians can give a child a number of self-service time bonuses per week or per month (`config.bonuses`): `count` bonuses per `period` (`week` or `month`), each adding `minutes` of extra time to today's allowance, with at most `maxPerDay` bonuses per day. The child uses them on the block screen when the allowance is exhausted (`TIME_UP` / `timeUp`), without waiting for a guardian. A bonus does not reset the used time: it adds extra time exactly like guardian extra time, so the dashboard still shows the real usage.

### `POST /api/device/bonus`

Body `{}`. Uses one bonus now: adds `minutes` to today's `allowance.extraSeconds` for the whole child (every device), records a `bonus_used` timeline event and notifies the guardians. Response `201` with the full [device state](#device-state) (already including the new allowance and counters), so the block lifts right away. Errors:

- `400` when the child has no bonuses (`config.bonuses` is `null`).
- `409` when every bonus of the current week or month is used, or when the daily maximum is reached. `message` tells which one.

Bonuses need connectivity (the server counts them across all devices). While `bonuses.remaining` is `0`, the child cannot ask the guardians for more time either: the block screen hides "Ask for more time" and `POST /api/device/time-request` answers `409`. Guardians can still give extra time from the dashboard (it warns them first).

Guardians can also turn requests off altogether while bonuses are on: `bonuses.timeRequests` (and `config.bonuses.timeRequests`) is then `false`, the block screen offers only the time bonuses (no "Ask for more time" and no used-up note about requests) and `POST /api/device/time-request` answers `409`. Clients must treat a missing `timeRequests` as `true`.

## Blocked screen

Whenever an app is blocked for any reason the app shows a full screen "Blocked" view stating the reason (time is up, outside allowed hours, app blocked by parents, schedule). A visible "Guardian area" button reveals the guardian code form with the 10 minutes / 1 hour / 24 hours resume choice. A correct code follows the [Deactivation](#deactivation) rules. When the reason is exhausted allowance, the blocked view additionally offers the [time bonuses](#time-bonuses) (when configured) and "Ask parents for more time" following [Extra-time requests](#extra-time-requests), unless every bonus of the period is used or the guardians turned requests off (`bonuses.timeRequests` is `false`); other block reasons never show them.

## Unlinking

A parent can delete a device from the dashboard. The next authenticated call returns `401`; the app must then remove all protections, clear the token and the cached state (including `guardianCode`), and return to the pairing screen. Deleting a device does not require a guardian code.

## iOS notes

The iOS app is built on the Screen Time API (FamilyControls + ManagedSettings + DeviceActivity), so:

- App identities are opaque `ApplicationToken`s selected on the device with `FamilyActivityPicker`. The parent opens the protected "Guardian area" on the child device (guardian code) to pick the apps for `block`, `allow_always` and for each `allow_only` schedule. Tokens are stored locally and mapped to the schedule `id` from the server state.
- iOS cannot enumerate installed apps, so `PUT /api/device/apps` is called once after pairing with an empty `apps` array. The dashboard explains that iOS app selection happens on the device.
- The dashboard app policy and schedule app pickers are disabled for iOS-only children, but the rest of the configuration (allowance, windows, schedules, holiday mode, system blocks, NextDNS) applies unchanged.
- Uninstall protection relies on `ManagedSettingsStore.application.denyAppRemoval`. Store blocking uses `appStore.maximumRating = 0` and `appStore.denyInAppPurchases`. Settings blocking is not possible with the Screen Time API and is reported as unsupported.
- NextDNS uses `NEDNSSettingsManager` with a DoH configuration; iOS asks the user to enable it in Settings once.

## Windows notes

- `appId` is the lowercase executable name, for example `chrome.exe`.
- Windows has no push notifications or FCM token; state and commands are delivered through heartbeats only.
- The child must use a standard (non-administrator) Windows account. Administrators can stop the service and are not restricted.
- Location requests require Windows location services to be enabled.
- NextDNS uses a local DNS forwarder that sends queries over DNS-over-HTTPS (DoH).
- The apps inventory combines Start menu shortcuts with apps seen in use.

## macOS notes

- `platform` is `macos` and `appId` is the bundle identifier, for example `com.apple.Safari` (the executable name for apps without one).
- macOS has no push notifications or FCM token; state and commands are delivered through heartbeats only.
- The child must use a standard (non-administrator) macOS account. Administrators can remove the app and are not restricted.
- A root guard daemon registered with `SMAppService` relaunches the menu bar agent when it is quit or killed; it must be approved once in System Settings > General > Login Items.
- Settings blocking closes System Settings, Activity Monitor, Terminal and Script Editor. Store blocking closes the App Store.
- NextDNS uses `NEDNSSettingsManager` with a DoH configuration; a guardian enables it once in System Settings > Network > Filters.
- The apps inventory scans `/Applications`, `/System/Applications` and `~/Applications`.
