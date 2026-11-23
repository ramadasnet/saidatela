// English texts of the public website: landing pages, login, invitation and error page.
export default {
    nav: {
        features: "Features",
        pricing: "Pricing",
        support: "Support",
        downloads: "Downloads",
        dashboard: "Dashboard",
        login: "Guardian login"
    },
    header: {
        home: "{app} home",
        navigation: "Primary navigation",
        toggle: "Toggle navigation",
        logout: "Log out",
        logoutConfirm: "Log out of your account?"
    },
    footer: {
        about: "Screen time, app rules and peace of mind for families with Android, iOS, macOS and Windows devices.",
        navigation: "Footer navigation"
    },
    openSource: {
        title: "Fully open source",
        text: "{app} is open source: tech-savvy users can inspect, customize, and run their own version of {app}.",
        link: "open source"
    },
    home: {
        seoTitle: "Screen time and app control for your kids' devices",
        seoDescription: "Saidatela pairs a child app for Android, iOS, Windows and macOS with a guardian dashboard: screen time limits synced across devices, allowed hours, app policies, schedules, holiday mode, location and an activity timeline.",
        hero: {
            eyebrow: "Parental controls for Android, iOS, Windows & macOS",
            titleLead: "Less screen, more",
            titleEmphasis: "everything else.",
            copy: "{app} keeps an eye on the screens, so you can keep an eye on the kids. One daily time budget per child, shared across every phone and tablet they own, plus allowed hours, app rules and schedules you set in a minute.",
            openDashboard: "Open the dashboard",
            startFree: "Start for free",
            seeFeatures: "See what it does",
            freePlan: "Free for one child and one device",
            noCard: "No credit card",
            offline: "Works offline on the device"
        },
        dial: {
            child: "Lucas · today",
            left: "left of {total}"
        },
        request: {
            title: "Mia asks for 20 minutes",
            source: "From the block screen",
            approve: "Approve",
            deny: "Deny"
        },
        homework: {
            title: "Homework, {time}",
            detail: "Only school apps are open"
        },
        overview: {
            eyebrow: "Everything in one place",
            titleLead: "The rules you already have in your head,",
            titleEmphasis: "written down once.",
            intro: "All the parental controls you need, for phones, tablets and computers, with one screen time budget per child no matter how many devices they use."
        },
        budget: {
            phone: "Phone",
            tablet: "Tablet",
            together: "Together",
            title: "One time budget per child",
            text: "Daily limits are shared across all of a child's devices. Extend with 10 to 60 extra minutes in one tap, or answer their request by email."
        },
        hours: {
            title: "Allowed hours",
            text: "Devices are fully blocked outside the hours you set, per weekday. Holiday mode relaxes the rules between two dates and switches itself off."
        },
        apps: {
            title: "App policies",
            text: "Always allow, always block, or follow the budget. Block Settings and the app store, and filter websites with a secure DNS."
        },
        location: {
            title: "Where are they?",
            text: "Ask any paired device for its position and see it on the map, with its accuracy and when it answered."
        },
        schedules: {
            homework: "Homework",
            blockAll: "Block all",
            title: "Schedules",
            text: "Homework time with only school apps, or no screens at all on Sunday evenings. Pick the days and hours, done."
        },
        timeline: {
            installed: "Installed",
            wifi: "Joined Wi-Fi",
            wifiName: "Grandma's house",
            vpn: "VPN connected",
            title: "Activity timeline",
            text: "New apps, Wi-Fi networks, VPNs, protection pauses and extra time, all in one feed per device."
        },
        pause: {
            code: "Guardian code · protection resumes at {time}",
            title: "Pause with a guardian code",
            text: "Read the current guardian code in the dashboard and type it on the device. It works even offline, can only be used once, and protection always switches back on by itself after 10 minutes, 1 hour or 24 hours."
        },
        steps: {
            eyebrow: "Up and running in minutes",
            title: "How it works",
            addTitle: "Add your child",
            addText: "Sign in with your Google, Microsoft or Apple account and register your child.",
            pairTitle: "Pair the device",
            pairText: "Install the app on the child's device(s) and scan or type the QR code shown in your Dashboard.",
            relaxTitle: "Get on with your day",
            relaxText: "Rules apply instantly. Adjust anything from the dashboard, give extra time, or pause protection with a code."
        },
        cta: {
            eyebrow: "Free to start",
            titleLead: "One child, one device,",
            titleEmphasis: "zero cost.",
            titleTail: "Upgrade when the family grows.",
            create: "Create your family",
            compare: "Compare plans"
        },
        openSource: {
            eyebrow: "Nothing to hide",
            text: "The web service and the Android, iOS, macOS and Windows apps are all open source. Families can run their own version of {app} if they wish to.",
            button: "View the source on GitHub"
        }
    },
    features: {
        seoTitle: "Features",
        seoDescription: "Everything Saidatela can do on Android, iOS, Windows and macOS devices.",
        eyebrow: "Features",
        titleLead: "What {app} does",
        titleEmphasis: "on each platform.",
        titleTail: "",
        intro: "Android, iOS, macOS, Windows... {app} supports all of them! But certain features are not available in some platforms, and a few are reserved for paid plans:",
        feature: "Feature",
        plans: "Plans",
        yes: "Yes",
        partial: "Partial",
        no: "No",
        comparePlans: "Compare plans",
        startFree: "Start for free",
        rows: {
            budget: {
                name: "Daily screen time budget",
                description: "One limit per child, synced across every device. Per weekday limits.",
                note: "iOS measures usage through Screen Time thresholds, so it is accurate to the minute rather than the second."
            },
            extraTime: {name: "Extra time", description: "Guardians extend today's allowance by 10, 20, 30, 45 or 60 minutes."},
            hours: {name: "Allowed hours", description: "Outside the allowed time of day the device is completely blocked."},
            holiday: {name: "Holiday mode", description: "Different limits and hours between two dates, disabled automatically afterwards."},
            appPolicies: {
                name: "App policies: always allow / always block",
                description: "Per app rules that override the budget or forbid an app entirely.",
                note: "On iOS apps are selected on the child device (Apple does not expose app identities to the web), the rest is managed from the dashboard."
            },
            blockSettings: {name: "Block system Settings", description: "Prevent the child from opening the OS settings.", note: "Apple's Screen Time API cannot block the Settings app."},
            blockStore: {name: "Block the app store", description: "Prevent installing new apps."},
            nextdns: {
                name: "NextDNS integration",
                description: "Encrypted DNS through your NextDNS configuration for filtering.",
                note: "iOS installs a DNS profile that must be enabled once in Settings. On macOS the DNS setting is enabled once in System Settings."
            },
            schedules: {name: "Schedules", description: "Allow only specific apps, or block everything, on given weekdays and hours."},
            location: {name: "Location requests", description: "Ask a device for its position and see it on the map.", note: "Windows and macOS require location services to be enabled."},
            autoLocation: {name: "Automatic location tracking", description: "Devices report their position by themselves when they move, unless privacy mode is on."},
            timeline: {name: "Activity timeline", description: "App installs, Wi-Fi networks, VPN connections, protection pauses, extra time.", note: "iOS cannot report installed apps."},
            tamper: {
                name: "Tamper resistance",
                description: "Device administrator, protected settings screens, uninstall protection.",
                note: "iOS relies on Screen Time's built in app removal restriction. On Windows and macOS the child must use a standard (non-administrator) account."
            },
            guardianCode: {name: "Offline guardian codes", description: "Pause protection with a code from the dashboard that changes every minute and is verified on the device, even without internet."},
            notifications: {name: "Child notifications", description: "15 and 5 minutes before the budget runs out or the device locks. Extra time received."},
            mcp: {name: "MCP server", description: "Control your child devices directly from ChatGPT, Claude, Grok Bot and other AI assistants."}
        }
    },
    pricing: {
        seoTitle: "Pricing",
        seoDescription: "Free, Plus and Max plans for Saidatela.",
        eyebrow: "Pricing",
        titleLead: "Simple yearly plans,",
        titleEmphasis: "no surprises.",
        intro: "Start free with one child and one device. Upgrade when the family grows. Paid plans are billed yearly through Creem and can be cancelled at any time.",
        promo: "{plan} is free for every family until {date}",
        promoTail: "No payment needed, just sign up.",
        mostFamilies: "Most families",
        includesMcp: "Includes MCP",
        perYear: "per year",
        freeForever: "Free forever",
        perMonth: "About {price} a month",
        startFree: "Start for free",
        choose: "Choose {plan}",
        yourPlan: "Your plan",
        upgradeTo: "Upgrade to {plan}",
        switchTo: "Switch to {plan}",
        downgradeTo: "Downgrade to {plan}",
        vatNote: "Prices include VAT where applicable. You can manage or cancel your subscription at any time."
    },
    plans: {
        autoLocation: "Automatic location tracking (Plus and Max)",
        parents: {one: "{count} guardian account", other: "{count} linked guardian accounts"},
        children: {one: "{count} child", other: "{count} children"},
        devices: {one: "{count} device per child", other: "{count} devices per child"},
        customSchedules: "Custom schedules",
        noCustomSchedules: "No custom schedules",
        mcp: "MCP server for AI assistants",
        noMcp: "No MCP server",
        crossPlatform: "Android, iOS, macOS, Windows",
        core: "Screen time, app policies, holiday mode",
        location: "Location requests and activity timeline"
    },
    downloads: {
        seoTitle: "Downloads",
        seoDescription: "Download the Saidatela child app for iOS, Android, Windows and macOS.",
        eyebrow: "Downloads",
        titleLead: "Install the child app",
        titleEmphasis: "on every device.",
        intro: "Install {app} on each device your child uses, then pair it from the guardian dashboard with a pairing code.",
        comingSoon: "Coming soon",
        ios: {
            text: "iPhone and iPad, iOS 16 or newer. Distributed as a beta through Apple TestFlight.",
            action: "Join on TestFlight",
            note: "Install the TestFlight app from the App Store first, then open the invite link on the device."
        },
        android: {
            text: "Phones and tablets with Android 8 or newer.",
            action: "Download the APK",
            note: "Allow installing apps from your browser when Android asks, then open the downloaded file."
        },
        windows: {
            text: "PCs and laptops with Windows 10 version 2004 or newer, or Windows 11, 64-bit.",
            action: "Download the installer",
            note: "Run the installer with an administrator account. Windows SmartScreen may ask you to confirm."
        },
        macos: {
            text: "Mac computers with macOS 14 Sonoma or newer. Runs from the menu bar.",
            action: "Download for Mac",
            note: "Install it with an administrator account, then approve the permissions macOS asks for."
        },
        nextStep: "Installed the app? Create a pairing code in the dashboard to connect the device to your child.",
        openDashboard: "Open the dashboard"
    },
    support: {
        seoTitle: "Support",
        seoDescription: "Get help with Saidatela.",
        eyebrow: "Support",
        title: "How can we help?",
        intro: "Ask our assistant anything about setting up devices, plans or the rules you can configure. If it cannot help, it will point you to us.",
        chatTitle: "{app} support chat",
        contactTitle: "Contact us",
        contactLead: "The chat assistant is not configured yet. Send an email to",
        contactTail: "and we will get back to you."
    },
    login: {
        seoTitle: "Login",
        eyebrow: "Guardians",
        titleLead: "Welcome",
        titleEmphasis: "back.",
        titleTail: "Or welcome, full stop.",
        intro: "Sign in or create your account in one step. No passwords to remember: the first sign in creates your family, and linked guardians join through an invitation.",
        providers: "Google, personal Microsoft and Apple accounts, or a one time email link",
        sameEmail: "Accounts with the same email address sign in to the same guardian account",
        free: "Free for one child and one device, upgrade any time",
        inviteNotice: "You are accepting an invitation. Sign in with the email address the invitation was sent to.",
        continueWith: "Continue with {provider}",
        orEmail: "or use your email",
        email: "Email address",
        emailPlaceholder: "you@example.com",
        sendLink: "Send me a sign in link",
        linkSent: "Check your inbox: we sent you a sign in link.",
        noMethods: "No login method is configured yet. Set the Google, Microsoft or Apple client ids, or the SMTP password."
    },
    invite: {
        seoTitle: "Invitation",
        title: "Family invitation",
        missingToken: "This invitation link is missing its token.",
        joined: "You joined the family.",
        acceptText: "Accept the invitation to manage the inviting family together with the other guardians. Your own family must be empty (no children or other guardians) to join.",
        accept: "Accept invitation",
        signInText: "Sign in with the email address the invitation was sent to and it will be accepted automatically.",
        signIn: "Sign in to accept"
    },
    authorize: {
        seoTitle: "Connect an app",
        wantsAccess: "wants to access your Saidatela family",
        signedInAs: "Signed in as {email}.",
        useAnotherAccount: "Use another account",
        canDoTitle: "It will be able to:",
        canScreenTime: "check screen time and app usage",
        canRules: "change screen time rules",
        canManage: "manage children, devices and guardians",
        canBilling: "send billing links",
        from: "Identifies itself as {host}.",
        selfNamed: "This name is provided by the app itself.",
        redirect: "It will send you back to {host}.",
        localWarning: "This app runs on this device. Continue only if you just started connecting it.",
        planRequired: "MCP connections are available on the Max plan.",
        upgrade: "Upgrade to Max",
        approve: "Allow",
        deny: "Deny",
        done: "You can return to {app}.",
        denied: "Access denied. You can return to {app}.",
        invalid: "This authorization request is invalid or has expired.",
        loading: "Checking the authorization request...",
        backToDashboard: "Back to the dashboard"
    },
    error: {
        eyebrow: "Error",
        notFoundTitle: "Page not found",
        notFoundText: "The page you are looking for does not exist or has moved.",
        text: "An unexpected error occurred. Please try again.",
        backHome: "Back to home",
        contactSupport: "Contact support"
    }
}
