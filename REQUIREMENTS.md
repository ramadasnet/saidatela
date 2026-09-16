# Requirements for the Chapperone app

Chapperone is an app that you can install on your child devices to control them. The app is paired with a parents dashboard,
available as a web app, to monitor and adjust the settings of the controller apps. The name puts the double p to make reference of an app,
so Chapperone instead of Chaperone.

I am developing it to replace Qustodio and Xbox Family Settings on my child devices. Features will be very similar to what
these two apps provider.

## Features

The following features must be made available:

- Restrict how much time can the child use his devices. This control is per child, so if a child has 3 devices, it should sync the used time among all these devices.
    - Parents can extend the screen time allowance if needed, with the predefined options of 10min, 20min, 30min, 45min and 60min.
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
- A special holiday mode can be activated. It allows setting a start and end date, and a different screen time allowance and time of the day allowances. The holiday mode is deactivated automatically once the set end date has passed.
- Parents can trigger a location request which will show on a map where the device of a child is right now.
- Parents can view a timeline of actions of their child devices. The following actions should be tracked:
    - App is installed
    - Wifi is connected (shows the connection name). If the wifi disconnects and connects to the same network again, this does not trigger a new event.
    - VPN connected (shows the VPN name).
    - Protection disabled (via online code, or via offline PIN code).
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

- TypeScript + Nuxt + Bun + Cloud Firestore with MongoDB compatibility database.
- Logging should be done with the "anyhow" module, settings should use the "setmeup" module.
- No hard coded settings, anything that can differ from one environment to another must be configurable via settings.

### Plans

- Free: for a single user account (parent), a single child and 1 device only. In this plan parents cannot set custom schedules.
- Plus: for 2 linked parent accounts, up to two child, 2 devices per child.
- Max: for 3 linked parent accounts, up to 5 child, 5 devices per child.

Plus will cost 39 EUR per year, Max will cost 69 EUR per year.

### Billing

Billing will be done via Stripe. The integration with Stripe must be in place for when the website goes live.

## Apps

Native apps for Android and iOS. The apps must be compatible with smartphones and tablets, including Android tablets and iPads.
Apps should have the following requirements:

- When the app is opened for the first time, it asks for a secure 10-char code that was previously generated at the parents dashboard.
    - The code is also generated as a QR, so the app should have the option to use the camera to scan that QR.
- The app should connect to the web API passing this code. If valid, it links the device with the correct device and child configuration.
- Right after registration, the parent is given the option of setting a PIN code to allow stopping the protections of the app temporarily.
  This is entirely optional.
- The app must register itself as a device admin, and include all the security features to make it as hard as possible for children
  to deactivate the app.
- App deactivation should work the same way as the registration: parents either use the PIN (if one was defined during registration), or
  generate a code online and the app connects to the API to check if the code is valid and proceed with deactivation.
    - When deactivating the protections, if an online code was used, an option to auto reactivate must ge given, with
      the presets 10min, 1 hour or 24 hours. If not selected, the app will not auto re-enable the protections.
      If the app protections were deactivated with a PIN code, the option to auto reactivate is mandatory and will show only 10min and 1 hour,
      and in this case parents should receive a notification on their parents dashboard that the device was unblocked with a PIN code.
- A notification should be shown to the child if they have less than 15min or less than 5min left of time allowance.
- A notification should be shown to the child if the device will auto lock in less than 15min or less than 5min due to time of day restrictions.
- If the parent gives extra time, a notification should be shown with the amount of time given.
- When an app is blocked due to any reason (time, forced block, etc), a screen with "blocked" is shown to the child. The parent can tap on the main text
  of this block screen at least 5 times in less than 2 seconds to show a form with the offline PIN code that can be used to unblock.

-

I need you to implement everything in that mono repo, so make sure to separate the modules accordingly (web, iOS app, android app).

If you are a bit uncertain about an implementation or decision, ask me first. You can spin up sub agents to work on the different parts of the
platform as needed.
