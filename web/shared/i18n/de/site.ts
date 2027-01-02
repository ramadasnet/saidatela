// German texts of the public website: landing pages, login, invitation and error page.
import type {Messages} from "../en"

const site: Messages["site"] = {
    nav: {
        features: "Funktionen",
        pricing: "Preise",
        support: "Hilfe",
        downloads: "Downloads",
        dashboard: "Dashboard",
        login: "Login für Erziehungsberechtigte"
    },
    header: {
        home: "{app} Startseite",
        navigation: "Hauptnavigation",
        toggle: "Navigation ein- oder ausblenden",
        logout: "Abmelden",
        logoutConfirm: "Möchtest du dich wirklich abmelden?"
    },
    footer: {
        about: "Bildschirmzeit, App-Regeln und ein gutes Gefühl für Familien mit Android-, iOS-, macOS- und Windows-Geräten.",
        navigation: "Footer-Navigation"
    },
    openSource: {
        title: "Komplett Open Source",
        text: "{app} ist Open Source: Technikaffine können den Code einsehen, anpassen und eine eigene {app}-Version betreiben.",
        link: "Open Source"
    },
    home: {
        seoTitle: "Bildschirmzeit und App-Kontrolle für die Geräte deiner Kinder",
        seoDescription:
            "Saidatela verbindet eine Kinder-App für Android, iOS, Windows und macOS mit einem Dashboard für Erziehungsberechtigte: geräteübergreifende Bildschirmzeit-Limits, erlaubte Zeiten, App-Regeln, Zeitpläne, Ferienmodus, Standort und ein Aktivitätsverlauf.",
        hero: {
            eyebrow: "Kindersicherung für Android, iOS, Windows & macOS",
            titleLead: "Weniger Bildschirm,",
            titleEmphasis: "mehr Leben.",
            copy: "{app} behält die Bildschirme im Blick, damit du deine Kinder im Blick behalten kannst. Ein tägliches Zeitbudget pro Kind, gemeinsam für alle Handys und Tablets, dazu erlaubte Zeiten, App-Regeln und Zeitpläne – in einer Minute eingerichtet.",
            openDashboard: "Zum Dashboard",
            startFree: "Kostenlos starten",
            seeFeatures: "Funktionen ansehen",
            freePlan: "Kostenlos für ein Kind und ein Gerät",
            noCard: "Keine Kreditkarte nötig",
            offline: "Funktioniert auch offline auf dem Gerät"
        },
        dial: {
            child: "Lucas · heute",
            left: "von {total} übrig"
        },
        request: {
            title: "Mia bittet um 20 Minuten",
            source: "Vom Sperrbildschirm",
            approve: "Erlauben",
            deny: "Ablehnen"
        },
        homework: {
            title: "Hausaufgaben, {time}",
            detail: "Nur Schul-Apps sind offen"
        },
        overview: {
            eyebrow: "Alles an einem Ort",
            titleLead: "Die Regeln, die du längst im Kopf hast –",
            titleEmphasis: "einmal festgehalten.",
            intro: "Alle Kindersicherungen, die du brauchst, für Handys, Tablets und Computer, mit einem Bildschirmzeit-Budget pro Kind, egal wie viele Geräte es nutzt."
        },
        budget: {
            phone: "Handy",
            tablet: "Tablet",
            together: "Gesamt",
            title: "Ein Zeitbudget pro Kind",
            text: "Tageslimits gelten gemeinsam für alle Geräte eines Kindes. Mit einem Tipp gibst du 10 bis 60 Minuten extra – oder du beantwortest die Anfrage per E-Mail."
        },
        hours: {
            title: "Erlaubte Zeiten",
            text: "Außerhalb der Zeiten, die du festlegst, sind die Geräte komplett gesperrt – für jeden Wochentag einzeln. Der Ferienmodus lockert die Regeln zwischen zwei Daten und schaltet sich danach von selbst ab."
        },
        apps: {
            title: "App-Regeln",
            text: "Immer erlauben, immer sperren oder nach Zeitbudget. Sperre die Einstellungen und den App Store und filtere Webseiten über ein sicheres DNS."
        },
        location: {
            title: "Wo sind die Kinder gerade?",
            text: "Frag jedes gekoppelte Gerät nach seinem Standort und sieh ihn auf der Karte – mit Genauigkeit und Zeitpunkt der Antwort."
        },
        schedules: {
            homework: "Hausaufgaben",
            blockAll: "Alles sperren",
            title: "Zeitpläne",
            text: "Hausaufgabenzeit nur mit Schul-Apps oder sonntagabends gar keine Bildschirme. Tage und Uhrzeiten wählen, fertig."
        },
        timeline: {
            installed: "Installiert:",
            wifi: "WLAN verbunden:",
            wifiName: "Bei Oma",
            vpn: "VPN verbunden",
            title: "Aktivitätsverlauf",
            text: "Neue Apps, WLAN-Netze, VPNs, Schutzpausen und Extrazeit – alles in einem Verlauf pro Gerät."
        },
        pause: {
            code: "Freigabecode · Schutz wieder aktiv um {time}",
            title: "Pause per Freigabecode",
            text: "Lies den aktuellen Freigabecode im Dashboard ab und gib ihn auf dem Gerät ein. Er funktioniert auch offline, gilt nur einmal, und der Schutz schaltet sich nach 10 Minuten, 1 Stunde oder 24 Stunden immer von selbst wieder ein."
        },
        steps: {
            eyebrow: "In wenigen Minuten startklar",
            title: "So funktioniert's",
            addTitle: "Kind hinzufügen",
            addText: "Melde dich mit deinem Google-, Microsoft- oder Apple-Konto an und füge dein Kind hinzu.",
            pairTitle: "Gerät koppeln",
            pairText: "Installiere die App auf den Geräten deines Kindes und scanne den QR-Code aus deinem Dashboard oder gib ihn ein.",
            relaxTitle: "Entspannt durch den Tag",
            relaxText: "Die Regeln greifen sofort. Passe alles im Dashboard an, schenk Extrazeit oder pausiere den Schutz mit einem Code."
        },
        cta: {
            eyebrow: "Kostenlos starten",
            titleLead: "Ein Kind, ein Gerät,",
            titleEmphasis: "null Kosten.",
            titleTail: "Upgrade, wenn die Familie wächst.",
            create: "Familie anlegen",
            compare: "Pläne vergleichen"
        },
        openSource: {
            eyebrow: "Nichts zu verbergen",
            text: "Der Webdienst und die Apps für Android, iOS, macOS und Windows sind komplett Open Source. Familien können ihre eigene Version von {app} betreiben, wenn sie möchten.",
            button: "Quellcode auf GitHub ansehen"
        }
    },
    features: {
        seoTitle: "Funktionen",
        seoDescription: "Alles, was Saidatela auf Android-, iOS-, Windows- und macOS-Geräten kann.",
        eyebrow: "Funktionen",
        titleLead: "Was {app}",
        titleEmphasis: "auf jeder Plattform",
        titleTail: "kann.",
        intro: "Android, iOS, macOS, Windows – {app} unterstützt sie alle! Manche Funktionen gibt es allerdings nicht auf allen Plattformen, und einige sind den Bezahlplänen vorbehalten:",
        feature: "Funktion",
        plans: "Pläne",
        yes: "Ja",
        partial: "Teilweise",
        no: "Nein",
        comparePlans: "Pläne vergleichen",
        startFree: "Kostenlos starten",
        rows: {
            budget: {
                name: "Tägliches Bildschirmzeit-Budget",
                description: "Ein Limit pro Kind, synchron auf allen Geräten. Limits je Wochentag.",
                note: "iOS misst die Nutzung über Bildschirmzeit-Schwellenwerte und ist daher minuten-, nicht sekundengenau."
            },
            extraTime: {name: "Extrazeit", description: "Erziehungsberechtigte verlängern das heutige Kontingent um 10, 20, 30, 45 oder 60 Minuten."},
            hours: {name: "Erlaubte Zeiten", description: "Außerhalb der erlaubten Tageszeit ist das Gerät komplett gesperrt."},
            holiday: {name: "Ferienmodus", description: "Andere Limits und Zeiten zwischen zwei Daten, danach automatisch wieder aus."},
            appPolicies: {
                name: "App-Regeln: immer erlauben / immer sperren",
                description: "Regeln pro App, die das Zeitbudget übergehen oder eine App ganz verbieten.",
                note: "Unter iOS werden Apps auf dem Gerät des Kindes ausgewählt (Apple gibt App-Identitäten nicht ans Web weiter), alles andere steuerst du im Dashboard."
            },
            blockSettings: {name: "Systemeinstellungen sperren", description: "Verhindert, dass dein Kind die Systemeinstellungen öffnet.", note: "Apples Bildschirmzeit-API kann die Einstellungen-App nicht sperren."},
            blockStore: {name: "App Store sperren", description: "Verhindert, dass neue Apps installiert werden."},
            nextdns: {
                name: "NextDNS-Integration",
                description: "Verschlüsseltes DNS über deine NextDNS-Konfiguration zum Filtern.",
                note: "iOS installiert ein DNS-Profil, das einmalig in den Einstellungen aktiviert werden muss. Unter macOS wird die DNS-Einstellung einmalig in den Systemeinstellungen aktiviert."
            },
            schedules: {name: "Zeitpläne", description: "Nur bestimmte Apps erlauben oder alles sperren – an festgelegten Wochentagen und Uhrzeiten."},
            locationSchedules: {name: "Standortbasierte Zeitpläne", description: "Geräte sind an festgelegten Wochentagen und Uhrzeiten nur im gewählten Bereich nutzbar. Nur im Max-Tarif verfügbar."},
            location: {name: "Standortabfragen", description: "Frag ein Gerät nach seinem Standort und sieh ihn auf der Karte.", note: "Unter Windows und macOS müssen die Standortdienste aktiviert sein."},
            autoLocation: {name: "Automatische Standortverfolgung", description: "Geräte melden ihren Standort von selbst, wenn sie sich bewegen, außer der Privatsphäre-Modus ist aktiv."},
            timeline: {name: "Aktivitätsverlauf", description: "App-Installationen, WLAN-Netze, VPN-Verbindungen, Schutzpausen, Extrazeit.", note: "iOS kann installierte Apps nicht melden."},
            tamper: {
                name: "Manipulationsschutz",
                description: "Geräteadministrator, geschützte Einstellungsseiten, Schutz vor Deinstallation.",
                note: "iOS setzt auf die eingebaute Bildschirmzeit-Sperre gegen das Löschen von Apps. Unter Windows und macOS muss das Kind ein Standardkonto (ohne Administratorrechte) verwenden."
            },
            guardianCode: {name: "Offline-Freigabecodes", description: "Pausiere den Schutz mit einem Code aus dem Dashboard, der sich jede Minute ändert und auf dem Gerät geprüft wird, auch ohne Internet."},
            notifications: {name: "Hinweise für Kinder", description: "15 und 5 Minuten bevor das Budget aufgebraucht ist oder das Gerät sperrt. Erhaltene Extrazeit."},
            aiAdvice: {
                name: "KI-Ratschläge",
                description: "Wöchentliche Empfehlungen für jedes Kind, mit einem Klick anwendbar. Optional, nur im Max-Tarif verfügbar.",
                note: "iOS kann installierte Apps nicht melden, daher stützen sich die Ratschläge dort auf Bildschirmzeit und Ereignisse."
            },
            mcp: {name: "MCP-Server", description: "Steuere die Geräte deiner Kinder direkt über ChatGPT, Claude, Grok Bot und andere KI-Assistenten."},
            appLock: {name: "App-Sperre für das Dashboard", description: "Schütze die installierte Dashboard-App mit Fingerabdruck, Gesichtserkennung oder der Displaysperre deines Handys oder Computers."}
        }
    },
    compare: {
        seoTitle: "Kindersicherungs-Apps im Vergleich",
        seoDescription: "So schneidet Saidatela im Vergleich mit Google Family Link, Microsoft Family Safety, Qustodio, Bark und Norton Family ab.",
        eyebrow: "Vergleich",
        titleLead: "{app} im Vergleich",
        titleEmphasis: "mit anderen Kindersicherungen.",
        intro: "Die meisten Familien starten mit dem, was auf dem Handy oder Computer schon dabei ist, und stoßen an Grenzen, sobald die Kinder mehr als ein Gerät haben. So schneidet {app} im Vergleich mit den beliebtesten Kindersicherungs-Apps ab.",
        footerLabel: "{app} im Vergleich mit",
        footerNavigation: "Vergleiche",
        vsLead: "{app} vs.",
        feature: "Funktion",
        price: "Preis",
        saidatelaPrice: "Kostenlos für 1 Kind und 1 Gerät. Plus für {plus} oder Max für {max} pro Jahr.",
        readMore: "Zum Vergleich",
        whyTitle: "Warum sich Familien für {app} entscheiden",
        tableTitle: "Direkt verglichen",
        moreTitle: "Weitere Vergleiche",
        allComparisons: "Alle Vergleiche",
        startFree: "Kostenlos starten",
        seeFeatures: "Alle Funktionen ansehen",
        disclaimer: "Die Angaben zu anderen Anbietern stammen von deren öffentlichen Websites und Hilfeseiten, Stand November 2026, und können sich ändern. Produktnamen sind Marken ihrer jeweiligen Inhaber.",
        rows: {
            bonuses: "Zeitboni, die das Kind ohne Nachfrage nutzt",
            locationSchedules: "Standortbasierte Zeitpläne: Nutzung nur im gewählten Bereich",
            android: "Android-Smartphones und -Tablets",
            ios: "iPhone und iPad",
            windows: "Windows-Computer",
            macos: "Mac-Computer",
            openSource: "Open Source, selbst hostbar",
            mcp: "Steuerung über KI-Assistenten (MCP)"
        },
        saidatelaNotes: {locationSchedules: "Max-Tarif, auf Android und iOS."},
        competitors: {
            familyLink: {
                summary: "Kostenlos, aber die Aufsicht funktioniert nur auf Android-Geräten, Chromebooks und Fitbit.",
                intro: "Google Family Link ist kostenlos und in Android integriert, deshalb nutzen es viele Familien. Es endet aber bei Googles eigenen Geräten: iPhones, iPads und Computer außer Chromebooks lassen sich nicht beaufsichtigen. {app} wendet dieselben Regeln auf Android, iOS, Windows und macOS an.",
                price: "Kostenlos",
                notes: {
                    bonuses: "Kinder können um mehr Zeit bitten, ein Elternteil muss jede Anfrage bestätigen.",
                    locationSchedules: "Nur Standortbenachrichtigungen, keine Regeln abhängig davon, wo dein Kind ist.",
                    ios: "iPhones und iPads lassen sich nicht beaufsichtigen. Es gelten nur einige Einstellungen des Google-Kontos.",
                    windows: "Nur Chromebooks lassen sich beaufsichtigen, andere Computer nicht.",
                    macos: "Nur Chromebooks lassen sich beaufsichtigen, andere Computer nicht."
                },
                reasons: {
                    devices: {title: "Jedes Gerät, nicht nur Android", text: "Kinder bleiben selten bei einer Plattform. {app} wendet dieselben Regeln auf das iPad von Oma, den Windows-Laptop für die Schule und den Familien-Mac an."},
                    budget: {title: "Ein Zeitbudget für alle Geräte", text: "{app} zählt die Bildschirmzeit pro Kind, nicht pro Gerät. Der Wechsel vom Handy zum Tablet setzt die Uhr nicht zurück."},
                    accounts: {title: "Kein Google-Konto für dein Kind", text: "Kinder sind Profile in deiner Familie, Geräte werden mit einem Kopplungscode verbunden. Du meldest dich mit Google, Microsoft, Apple oder einem E-Mail-Link an."}
                }
            },
            familySafety: {
                summary: "Stark auf Windows und Xbox, aber die Bildschirmzeitlimits greifen nicht auf iPhones, iPads oder Macs.",
                intro: "Microsoft Family Safety ist kostenlos und funktioniert gut auf Windows-PCs und Xbox-Konsolen. Die Bildschirmzeitlimits gelten nicht für iPhones, iPads oder Macs, Android bekommt nur Limits pro App, und der Webfilter funktioniert nur in Microsoft Edge. {app} setzt dieselben Regeln auf Android, iOS, Windows und macOS durch.",
                price: "Kostenlos",
                notes: {
                    bonuses: "Kinder können um mehr Zeit bitten, ein Elternteil muss jede Anfrage bestätigen.",
                    android: "Nur Limits für Apps und Spiele, kein Bildschirmzeitlimit für das ganze Gerät.",
                    ios: "Die iOS-App ist für Eltern. Bildschirmzeitlimits gelten nicht für iPhones und iPads."
                },
                reasons: {
                    devices: {title: "Regeln, die auch auf iPhone und Mac gelten", text: "Tagesbudgets, erlaubte Zeiten, Zeitpläne und Ferienmodus funktionieren auf jeder Plattform, die {app} unterstützt, gleich, auch auf iOS und macOS."},
                    browsers: {title: "Webfilter in jedem Browser", text: "Family Safety filtert Websites in Microsoft Edge und blockiert dafür andere Browser. {app} filtert über NextDNS auf DNS-Ebene, egal welchen Browser dein Kind nutzt."},
                    offline: {
                        title: "Schutz pausieren, auch offline",
                        text: "Lies den aktuellen Freigabecode im Dashboard ab und gib ihn auf dem Gerät ein. Er funktioniert ohne Internet, gilt nur einmal, und der Schutz schaltet sich immer von selbst wieder ein."
                    }
                }
            },
            qustodio: {
                summary: "Unterstützt alle Plattformen, ist aber nicht quelloffen und kostet ab 59,95 $ pro Jahr.",
                intro: "Qustodio unterstützt viele Geräte und hat eine lange Funktionsliste, mit passendem Preis: Basic kostet 59,95 $ und Complete 104,95 $ pro Jahr. {app} deckt ebenfalls Android, iOS, Windows und macOS ab, startet kostenlos und ist komplett Open Source.",
                price: "Ab 59,95 $ pro Jahr",
                notes: {locationSchedules: "Nur Standortbenachrichtigungen, keine Regeln abhängig davon, wo dein Kind ist."},
                reasons: {
                    price: {title: "Weniger zahlen, oder gar nichts", text: "{app} ist kostenlos für ein Kind und ein Gerät. Plus kostet {plus} pro Jahr, und Max mit bis zu 10 Kindern und dem MCP-Server kostet {max} pro Jahr."},
                    openSource: {title: "Open Source, nichts versteckt", text: "Der Webdienst und alle Kinder-Apps sind Open Source. Prüfe genau, was erfasst wird, oder betreibe deinen eigenen {app}-Server."},
                    privacy: {
                        title: "Klare Regeln statt Überwachung",
                        text: "Bei {app} geht es um Regeln, die dein Kind versteht: Zeitbudgets, erlaubte Zeiten, App-Regeln und Zeitpläne. Der Privatsphäre-Modus schaltet die automatische Standorterfassung pro Kind ab."
                    }
                }
            },
            bark: {
                summary: "Basiert auf dem Durchsuchen der Nachrichten und sozialen Medien deines Kindes, ab 14 $ pro Monat.",
                intro: "Bark ist bekannt dafür, Nachrichten, Apps und soziale Medien zu überwachen und Eltern vor möglichen Gefahren zu warnen. Das heißt: Ein Dienst liest die privaten Unterhaltungen deines Kindes, und die Tarife beginnen bei 14 $ pro Monat. {app} geht einen anderen Weg: klare Limits und Regeln auf jedem Gerät, ohne Nachrichten zu lesen.",
                price: "Ab 14 $ pro Monat",
                notes: {locationSchedules: "Nur Standortbenachrichtigungen, keine Regeln abhängig davon, wo dein Kind ist."},
                reasons: {
                    privacy: {title: "Regeln statt mitlesen", text: "{app} liest nie die Nachrichten, Chats oder Fotos deines Kindes. Es verwaltet Zeit, Apps und Websites und bewahrt so das Vertrauen zwischen dir und deinem Kind."},
                    price: {title: "Ein Jahrespreis statt einer Monatsrechnung", text: "{app} ist kostenlos für ein Kind und ein Gerät, und der Max-Tarif kostet {max} pro Jahr für bis zu 10 Kinder."},
                    budget: {title: "Bildschirmzeit, die zusammenzählt", text: "Ein Tagesbudget pro Kind, geteilt über alle seine Geräte, mit erlaubten Zeiten, Ferienmodus und Zeitplänen für die Hausaufgaben."}
                }
            },
            nortonFamily: {
                summary: "Kommt mit den Sicherheits-Abos von Norton, ohne Unterstützung für Mac-Computer.",
                intro: "Norton Family beaufsichtigt Windows-PCs, Android-Geräte, iPhones und iPads und ist in einigen Norton-360-Sicherheitspaketen enthalten. Macs werden nicht unterstützt, und oft kaufst du dafür ein ganzes Antivirus-Paket. {app} ist ein eigenständiger Kindersicherungsdienst für Android, iOS, Windows und macOS.",
                price: "Kostenpflichtiges Abo, in einigen Norton-360-Paketen enthalten",
                notes: {locationSchedules: "Nur Standortbenachrichtigungen, keine Regeln abhängig davon, wo dein Kind ist.", macos: "Mac-Computer werden nicht unterstützt."},
                reasons: {
                    devices: {title: "Macs inklusive", text: "{app} hat eine native macOS-App mit denselben Regeln wie auf Smartphones, Tablets und Windows-PCs."},
                    focus: {title: "Kindersicherung statt Antivirus-Paket", text: "Du bekommst genau das, was Familien brauchen: Zeitbudgets, App-Regeln, Zeitpläne, Standort und einen Aktivitätsverlauf, kostenlos zum Start."},
                    offline: {
                        title: "Schutz pausieren, auch offline",
                        text: "Lies den aktuellen Freigabecode im Dashboard ab und gib ihn auf dem Gerät ein. Er funktioniert ohne Internet, gilt nur einmal, und der Schutz schaltet sich immer von selbst wieder ein."
                    }
                }
            }
        }
    },
    pricing: {
        seoTitle: "Preise",
        seoDescription: "Die Pläne Free, Plus und Max von Saidatela.",
        eyebrow: "Preise",
        titleLead: "Einfache Jahrespläne,",
        titleEmphasis: "keine Überraschungen.",
        intro: "Starte kostenlos mit einem Kind und einem Gerät. Upgrade, wenn die Familie wächst. Bezahlpläne werden jährlich über Stripe abgerechnet und sind jederzeit kündbar.",
        promo: "{plan} ist für alle Familien kostenlos bis {date}",
        promoTail: "Keine Zahlung nötig, einfach registrieren.",
        mostFamilies: "Beliebteste Wahl",
        includesMcp: "Inklusive MCP",
        perYear: "pro Jahr",
        freeForever: "Für immer kostenlos",
        perMonth: "Etwa {price} im Monat",
        startFree: "Kostenlos starten",
        choose: "{plan} wählen",
        yourPlan: "Dein Tarif",
        upgradeTo: "Upgrade auf {plan}",
        switchTo: "Zu {plan} wechseln",
        downgradeTo: "Auf {plan} herabstufen",
        vatNote: "Preise inkl. MwSt., sofern anfallend. Du kannst dein Abo jederzeit verwalten oder kündigen."
    },
    plans: {
        autoLocation: "Automatische Standortverfolgung",
        locationSchedules: "Standortbasierte Zeitpläne",
        aiAdvice: "Wöchentliche KI-Ratschläge für jedes Kind",
        parents: {one: "{count} Konto für Erziehungsberechtigte", other: "{count} verknüpfte Konten für Erziehungsberechtigte"},
        children: {one: "{count} Kind", other: "{count} Kinder"},
        devices: {one: "{count} Gerät pro Kind", other: "{count} Geräte pro Kind"},
        customSchedules: "Eigene Zeitpläne",
        noCustomSchedules: "Keine eigenen Zeitpläne",
        mcp: "MCP-Server für KI-Assistenten",
        noMcp: "Kein MCP-Server",
        crossPlatform: "Android, iOS, macOS, Windows",
        core: "Bildschirmzeit, App-Regeln, Ferienmodus",
        location: "Standortabfragen und Aktivitätsverlauf"
    },
    legal: {
        navigation: "Rechtliches",
        terms: "AGB",
        privacy: "Datenschutzerklärung",
        impressum: "Impressum",
        updated: "Gültig ab {date}",
        failed: "Diese Seite konnte nicht geladen werden."
    },
    downloads: {
        seoTitle: "Downloads",
        seoDescription: "Lade die Saidatela-App für Kinder für iOS, Android, Windows und macOS herunter.",
        eyebrow: "Downloads",
        titleLead: "Installiere die Kinder-App",
        titleEmphasis: "auf jedem Gerät.",
        intro: "Installiere {app} auf jedem Gerät, das dein Kind nutzt, und kopple es danach im Dashboard mit einem Kopplungscode.",
        comingSoon: "Bald verfügbar",
        ios: {
            text: "iPhone und iPad ab iOS 16. Als Beta über Apple TestFlight verteilt.",
            action: "Über TestFlight beitreten",
            note: "Installiere zuerst die TestFlight-App aus dem App Store und öffne dann den Einladungslink auf dem Gerät."
        },
        android: {
            text: "Smartphones und Tablets ab Android 8.",
            action: "APK herunterladen",
            note: "Erlaube die Installation von Apps aus deinem Browser, wenn Android fragt, und öffne dann die heruntergeladene Datei.",
            playAction: "Bei Google Play laden",
            playNote: "Direkt über Google Play auf dem Gerät deines Kindes installieren."
        },
        windows: {
            text: "PCs und Laptops mit Windows 10 ab Version 2004 oder Windows 11, 64 Bit.",
            action: "Installer herunterladen",
            note: "Starte den Installer mit einem Administratorkonto. Windows SmartScreen fragt eventuell nach einer Bestätigung."
        },
        macos: {
            text: "Mac-Computer ab macOS 14 Sonoma. Läuft in der Menüleiste.",
            action: "Für Mac herunterladen",
            note: "Installiere die App mit einem Administratorkonto und bestätige dann die Berechtigungen, nach denen macOS fragt."
        },
        nextStep: "App installiert? Erstelle im Dashboard einen Kopplungscode, um das Gerät mit deinem Kind zu verbinden.",
        openDashboard: "Zum Dashboard"
    },
    support: {
        seoTitle: "Hilfe",
        seoDescription: "Hilfe rund um Saidatela.",
        title: "Hilfe",
        chatTitle: "{app} Support-Chat",
        contactTitle: "Schreib uns",
        contactLead: "Der Chat-Assistent ist noch nicht eingerichtet. Schick eine E-Mail an",
        contactTail: "und wir melden uns bei dir."
    },
    login: {
        seoTitle: "Anmelden",
        eyebrow: "Erziehungsberechtigte",
        titleLead: "Willkommen",
        titleEmphasis: "zurück.",
        titleTail: "Oder einfach: willkommen.",
        intro: "Melde dich an oder erstelle dein Konto in einem Schritt. Keine Passwörter zum Merken: Bei der ersten Anmeldung wird deine Familie angelegt, weitere Erziehungsberechtigte kommen per Einladung dazu.",
        providers: "Google-, private Microsoft- und Apple-Konten oder ein einmaliger E-Mail-Link",
        sameEmail: "Konten mit derselben E-Mail-Adresse führen zum selben Konto für Erziehungsberechtigte",
        free: "Kostenlos für ein Kind und ein Gerät, Upgrade jederzeit möglich",
        inviteNotice: "Du nimmst gerade eine Einladung an. Melde dich mit der E-Mail-Adresse an, an die die Einladung geschickt wurde.",
        recoveryNotice: "Du hast die App-Sperre verlassen, daher meldet sich dieses Gerät nur per E-Mail-Link an. Gib deine E-Mail-Adresse ein, um einen Anmeldelink zu erhalten.",
        continueWith: "Weiter mit {provider}",
        orEmail: "oder mit deiner E-Mail",
        email: "E-Mail-Adresse",
        emailPlaceholder: "du@beispiel.de",
        sendLink: "Anmeldelink schicken",
        linkSent: "Schau in dein Postfach: Wir haben dir einen Anmeldelink geschickt.",
        noMethods: "Es ist noch keine Anmeldemethode eingerichtet. Hinterlege die Client-IDs für Google, Microsoft oder Apple oder das SMTP-Passwort."
    },
    invite: {
        seoTitle: "Einladung",
        title: "Familieneinladung",
        missingToken: "In diesem Einladungslink fehlt der Token.",
        joined: "Du bist der Familie beigetreten.",
        acceptText: "Nimm die Einladung an, um die einladende Familie gemeinsam mit den anderen Erziehungsberechtigten zu verwalten. Deine eigene Familie muss dafür leer sein (keine Kinder und keine weiteren Erziehungsberechtigten).",
        accept: "Einladung annehmen",
        signInText: "Melde dich mit der E-Mail-Adresse an, an die die Einladung geschickt wurde – sie wird dann automatisch angenommen.",
        signIn: "Anmelden und annehmen"
    },
    authorize: {
        seoTitle: "App verbinden",
        wantsAccess: "möchte auf deine Saidatela-Familie zugreifen",
        signedInAs: "Angemeldet als {email}.",
        useAnotherAccount: "Anderes Konto verwenden",
        canDoTitle: "Sie kann:",
        canScreenTime: "Bildschirmzeit und App-Nutzung abrufen",
        canRules: "Bildschirmzeit-Regeln ändern",
        canManage: "Kinder, Geräte und Erziehungsberechtigte verwalten",
        canBilling: "Abrechnungslinks senden",
        from: "Identifiziert sich als {host}.",
        selfNamed: "Dieser Name stammt von der App selbst.",
        redirect: "Sie schickt dich zurück zu {host}.",
        localWarning: "Diese App läuft auf diesem Gerät. Fahre nur fort, wenn du gerade begonnen hast, sie zu verbinden.",
        planRequired: "MCP-Verbindungen gibt es im Max-Tarif.",
        upgrade: "Auf Max upgraden",
        approve: "Erlauben",
        deny: "Ablehnen",
        done: "Du kannst zu {app} zurückkehren.",
        denied: "Zugriff abgelehnt. Du kannst zu {app} zurückkehren.",
        invalid: "Diese Autorisierungsanfrage ist ungültig oder abgelaufen.",
        loading: "Die Autorisierungsanfrage wird geprüft...",
        backToDashboard: "Zum Dashboard"
    },
    error: {
        eyebrow: "Fehler",
        notFoundTitle: "Seite nicht gefunden",
        notFoundText: "Die Seite, die du suchst, gibt es nicht oder sie ist umgezogen.",
        text: "Ein unerwarteter Fehler ist aufgetreten. Bitte versuch es noch einmal.",
        backHome: "Zur Startseite",
        contactSupport: "Support kontaktieren"
    }
}

export default site
