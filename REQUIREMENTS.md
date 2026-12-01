# Requirements for the Saidatela app

Saidatela is an app that you can install on your child devices to control them. The app is paired with a parents dashboard,
available as a web app, to monitor and adjust the settings of the controller apps.

I am developing it to replace Qustodio and Xbox Family Settings on my child devices. Features will be very similar to what
these two apps provider.

## Features

The following features must be made available:

- Restrict how much time can the child use his devices. This control is per child, so if a child has 3 devices, it should sync the used time among all these devices.
    - Parents can extend the screen time allowance if needed, with the predefined options of 10min, 20min, 30min, 45min and 60min.
    - Guardians can give each child a number of time bonuses per week or per month (for example 5 bonuses of 30 minutes per month, with a
      maximum of 2 per day). The child uses them from the block screen without asking. They add time without resetting the used time.
      Once all bonuses of the period are used, the child cannot ask for more time; guardians get a warning (but can proceed) when giving
      extra time. Bonuses are tracked in the timeline.
- Restrict the times in which devices can be used. For example, from 08:00 till 21:00. Outside these times, the device is completely blocked.
- Control app usage. By default, an app is allowed to be used within the time allowance. Parents can set each app policy to one of the following options:
    - Always allow (unrestricted use regardless of the screen time allowance). The time restriction (ie. 08:00 till 21:00) still applies.
    - Always block (app must NOT open, and if detected as open, must close immediately).
    - The system Settings and Play Store / App Store can also be blocked. These two only have allowed or blocked options.
    - An integration with NextDNS can be enabled. Parents can set the NextDNS code and the app will change the device network DNS settings to use the encrypted
      endpoint from NextDNS with the passed code (if this is possible at all).
- Schedules can be set for the child. A schedule is compromised of days of week, a start and end time, and one of the following actions:
    - Allow only specific apps (follow the time allowance).
    - Block all apps.
- Location-based schedules are available on the Max plan only.
- On the Max plan, parents can turn on AI recommendations for the children in the account settings (applies to the whole family). They are generated every Monday at 6AM (family timezone) and shown on an Advice panel on the dashboard overview. If no advice is acted on for more than 8 weeks, the toggle is turned off automatically.
- A special holiday mode can be activated. It allows setting a start and end date, and a different screen time allowance and time of the day allowances. The holiday mode is deactivated automatically once the set end date has passed.
- Parents can trigger a location request which will show on a map where the device of a child is right now. The timeline and map show a geocoded address when available, using free on-device geocoding first, then Mapbox with Google fallback.
- Per-child Privacy mode disables automatic location collection and limits the timeline to pairing/removal, protection pause/restart and extra time (guardian grants and weekly/monthly bonuses). Manual location requests remain available.
- On Plus and Max with privacy mode off, battery-friendly automatic location updates appear in the timeline, at most once every five minutes and only after movement beyond 100 metres or the combined accuracy of the fixes, whichever is larger.
- Parents can view a timeline of actions of their child devices. The following actions should be tracked:
    - App is installed
    - Wifi is connected (shows the connection name). If the wifi disconnects and connects to the same network again, this does not trigger a new event.
    - VPN connected (shows the VPN name).
    - Protection disabled (via a guardian code).
    - Extra time given (and how long).

## Web frontend

The website must be developed with the following requirements:

- Home landing page with an attractive callout.
- Features page listing all the features available for Android and for iOS.
- Subscription page, where users can purchase a subscription.
- Parents dashboard with the following:
    - Child management (register, update, delete).
    - Device management (register, update, delete) for each child.
    - Map showing where each device is (depends on a location request). Parents can trigger the location update from here.
    - Timeline of events for a child device.
    - Control of apps, schedules, etc (as described in the service features).
- Support page, that will use a linked

### Stack and code standards

- TypeScript + Nuxt + Bun + Cloudflare D1.
- Logging should be done with the "anyhow" module, settings should use the "setmeup" module.
- No hard coded settings, anything that can differ from one environment to another must be configurable via settings.

### Plans

- Free: for a single user account (parent), a single child and 1 device only. In this plan parents cannot set custom schedules.
- Plus: for 2 linked parent accounts, up to two child, 2 devices per child, automatic location tracking.
- Max: for 3 linked parent accounts, up to 10 children, 10 devices per child, automatic location tracking, location-based schedules, weekly AI advice.

Plus will cost 39 EUR per year, Max will cost 59 EUR per year.

### Billing

Billing will be done via Paddle (merchant of record). The integration with Paddle must be in place for when the website goes live.

## Apps

Native apps for Android and iOS. The apps must be compatible with smartphones and tablets, including Android tablets and iPads.
Apps should have the following requirements:

- When the app is opened for the first time, it asks for a secure 10-char code that was previously generated at the parents dashboard.
    - The code is also generated as a QR, so the app should have the option to use the camera to scan that QR.
- The app should connect to the web API passing this code. If valid, it links the device with the correct device and child configuration.
- The app must register itself as a device admin, and include all the security features to make it as hard as possible for children
  to deactivate the app.
- App deactivation uses a guardian code, similar to 2FA: the parents dashboard shows a time based code that changes every minute, and the
  app verifies it offline (no internet needed). There is no static PIN.
    - When deactivating the protections, auto reactivation is mandatory with the presets 10min, 1 hour or 24 hours, and parents
      receive a notification on their parents dashboard that the device was unblocked with a guardian code.
- A notification should be shown to the child if they have less than 15min or less than 5min left of time allowance.
- A notification should be shown to the child if the device will auto lock in less than 15min or less than 5min due to time of day restrictions.
- If the parent gives extra time, a notification should be shown with the amount of time given.
- When an app is blocked due to any reason (time, forced block, etc), a screen with "blocked" is shown to the child. A "Guardian area" button on
  this screen shows the guardian code form that can be used to unblock.
- Granting a newly required permission must always be possible, even while protection is active.

-

I need you to implement everything in that mono repo, so make sure to separate the modules accordingly (web, iOS app, android app).

If you are a bit uncertain about an implementation or decision, ask me first. You can spin up sub agents to work on the different parts of the
platform as needed.
