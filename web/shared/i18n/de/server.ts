// German texts produced by the server: API errors, emails and dashboard notifications.
import type {Messages} from "../en"

const server: Messages["server"] = {
    errors: {
        tooManyRequests: "Zu viele Anfragen, bitte versuche es später erneut",
        invalidId: "Ungültige Kennung",
        invalidRequest: "Einige der übermittelten Werte sind ungültig",
        authRequired: "Anmeldung erforderlich",
        ownerOnly: "Nur der Familienverwalter kann das tun",
        familyMissing: "Der Familieneintrag fehlt",
        supportConsentChanged: "Die Angaben zum Support-Zugriff haben sich geändert. Lade die Seite neu und versuche es erneut.",
        unknownProvider: "Unbekannter Anmeldeanbieter",
        missingLoginToken: "Anmeldetoken fehlt",
        loginFailed: "Anmeldung fehlgeschlagen",
        loginCancelled: "Die Anmeldung wurde abgebrochen oder abgelehnt",
        emailLoginNotConfigured: "Die Anmeldung per E-Mail ist nicht eingerichtet",
        loginLinkInvalid: "Dieser Anmeldelink ist ungültig oder abgelaufen",
        loginNoAccount: "Für diese E-Mail-Adresse gibt es kein Konto. Erstelle zuerst eins mit Google, Microsoft oder Apple.",
        providerFailed: "Anmeldung mit {provider} fehlgeschlagen ({status})",
        loginSessionExpired: "Die Anmeldesitzung ist ungültig oder abgelaufen, bitte versuche es erneut",
        profileUnreadable: "Das {provider}-Profil konnte nicht gelesen werden",
        microsoftPersonalOnly: "Es werden nur private Microsoft-Konten unterstützt. Für Arbeits- oder Schulkonten nutze bitte eine andere Anmeldeoption.",
        providerNotConfigured: "Die Anmeldung mit {provider} ist nicht eingerichtet",
        mcpPlan: "MCP ist im Max-Tarif verfügbar. Wechsle den Tarif, um es zu nutzen.",
        oauthUnknownClient: "Diese App ist nicht bei Saidatela registriert.",
        oauthRedirectMismatch: "Die Rücksprungadresse der App stimmt nicht mit ihrer Registrierung überein.",
        oauthRequestInvalid: "Diese Autorisierungsanfrage ist ungültig oder abgelaufen.",
        noVerifiedEmail: "Dein Konto hat keine bestätigte E-Mail-Adresse",
        parentLimit: {one: "Dein {plan}-Tarif erlaubt {count} Konto für Erziehungsberechtigte", other: "Dein {plan}-Tarif erlaubt {count} Konten für Erziehungsberechtigte"},
        alreadyMember: "Diese erziehungsberechtigte Person gehört bereits zu deiner Familie",
        inviteInvalid: "Diese Einladung ist ungültig oder abgelaufen",
        inviteWrongEmail: "Diese Einladung wurde an {email} gesendet",
        inviteFamilyGone: "Die einladende Familie existiert nicht mehr",
        inviteFamilyFull: "Die einladende Familie hat ihr Limit an Konten für Erziehungsberechtigte erreicht",
        leaveFamilyFirst: "Entferne deine Kinder und die anderen Erziehungsberechtigten aus deiner aktuellen Familie, bevor du einer anderen beitrittst",
        cancelSubscriptionFirst: "Kündige das Abo deiner Familie, bevor du einer anderen Familie beitrittst",
        ownerCannotBeRemoved: "Der Familienverwalter kann nicht entfernt werden",
        parentNotFound: "Erziehungsberechtigte Person in dieser Familie nicht gefunden",
        inviteNotFound: "Einladung nicht gefunden",
        childLimit: {one: "Dein {plan}-Tarif erlaubt {count} Kind. Wechsle den Tarif, um weitere hinzuzufügen.", other: "Dein {plan}-Tarif erlaubt {count} Kinder. Wechsle den Tarif, um weitere hinzuzufügen."},
        deviceLimit: {one: "Dein {plan}-Tarif erlaubt {count} Gerät pro Kind. Wechsle den Tarif, um weitere hinzuzufügen.", other: "Dein {plan}-Tarif erlaubt {count} Geräte pro Kind. Wechsle den Tarif, um weitere hinzuzufügen."},
        schedulesRequirePlan: "Eigene Zeitpläne erfordern den Plus- oder Max-Tarif",
        locationSchedulesRequirePlan: "Standortbasierte Zeitpläne erfordern den Max-Tarif",
        extraTimePreset: "Die Extrazeit muss {presets} Minuten betragen",
        bonusesDisabled: "Dieses Kind hat keine Zeitboni",
        bonusesUsedUpWeek: "Alle Zeitboni dieser Woche sind aufgebraucht",
        bonusesUsedUpMonth: "Alle Zeitboni dieses Monats sind aufgebraucht",
        bonusDailyLimit: "Das Tageslimit für Zeitboni ist erreicht. Weitere Boni gibt es morgen",
        timeRequestBonusesUsedUpWeek: "Alle Zeitboni dieser Woche sind aufgebraucht, daher kannst du erst nächste Woche wieder um mehr Zeit bitten",
        timeRequestBonusesUsedUpMonth: "Alle Zeitboni dieses Monats sind aufgebraucht, daher kannst du erst nächsten Monat wieder um mehr Zeit bitten",
        timeRequestsDisabled: "Um mehr Zeit bitten ist ausgeschaltet, solange Zeitboni aktiv sind",
        childNotFound: "Kind nicht gefunden",
        deviceNotFound: "Gerät nicht gefunden",
        requestNotFound: "Anfrage nicht gefunden",
        requestAlreadyApproved: "Diese Anfrage wurde bereits genehmigt",
        requestAlreadyDenied: "Diese Anfrage wurde bereits abgelehnt",
        requestExpired: "Diese Anfrage ist abgelaufen",
        billingNotConfigured: "Die Abrechnung ist noch nicht eingerichtet",
        checkoutFailed: "Stripe hat keinen Bezahllink zurückgegeben",
        paymentDeclined: "Die Zahlung wurde abgelehnt. Aktualisiere deine Zahlungsmethode in der Abrechnung und versuche es erneut.",
        chargeChanged: "Der Betrag für diesen Wechsel hat sich geändert, deshalb wurde nichts geändert. Wähle den Tarif erneut, um den neuen Betrag zu sehen.",
        planAlreadyActive: "Deine Familie hat diesen Tarif bereits abonniert",
        planChangeBlocked: "Reaktiviere dein Abo oder begleiche die offene Zahlung, bevor du den Tarif wechselst",
        noBillingAccount: "Diese Familie hat noch kein Abrechnungskonto",
        noRenewingSubscription: "Diese Familie hat kein sich verlängerndes Abo, das herabgestuft werden kann",
        noScheduledDowngrade: "Für dieses Abo ist keine Herabstufung geplant",
        reactivationPreset: "Die automatische Reaktivierung muss nach {presets} Minuten erfolgen",
        deviceAlreadyPaired: "Dieses Gerät ist bereits gekoppelt",
        deviceNotPaired: "Dieses Gerät wurde noch nicht gekoppelt",
        deviceNotCovered: "Dieses Gerät ist nicht in deinem Tarif enthalten. Wechsle den Tarif, um es wieder zu nutzen.",
        pairingCodeInvalid: "Ungültiger oder abgelaufener Kopplungscode",
        pairingCodeUsed: "Dieser Kopplungscode wurde bereits verwendet",
        wrongPlatform: "Dieses Gerät wurde als {platform} registriert",
        childGone: "Das Kind dieses Geräts existiert nicht mehr",
        commandNotFound: "Befehl nicht gefunden",
        deviceTokenRequired: "Geräte-Token erforderlich",
        deviceNotLinked: "Das Gerät ist nicht verknüpft",
        aiNotConfigured: "KI-Empfehlungen sind noch nicht eingerichtet",
        aiAdviceRequiresPlan: "KI-Ratschläge erfordern den Max-Tarif",
        aiRequestFailed: "KI-Empfehlungen konnten gerade nicht abgerufen werden, bitte versuche es später erneut",
        aiInvalidResponse: "Der KI-Anbieter hat eine unerwartete Antwort geliefert, bitte versuche es erneut",
        aiRecommendationNotFound: "Keine KI-Empfehlung für dieses Kind gefunden",
        aiActionNotFound: "Empfohlene Aktion nicht gefunden"
    },
    mail: {
        footer: "Diese E-Mail wurde von Saidatela gesendet.",
        linkFallback: "Falls der Button nicht funktioniert, öffne diesen Link: {url}",
        magicLink: {
            subject: "Bei {app} anmelden",
            text: "Melde dich mit diesem Link bei {app} an: {link}\n\nDer Link läuft in {minutes} Minuten ab. Falls du ihn nicht angefordert hast, kannst du diese E-Mail ignorieren.",
            title: "Anmelden",
            body: "Melde dich über den Button unten an. Der Link läuft in {minutes} Minuten ab. Falls du ihn nicht angefordert hast, kannst du diese E-Mail ignorieren.",
            action: "Bei {app} anmelden"
        },
        invite: {
            subject: "{inviter} hat dich zu {family} bei {app} eingeladen",
            text: "{inviter} hat dich eingeladen, {family} bei {app} zu verwalten. Nimm die Einladung hier an: {link}",
            title: "Du wurdest eingeladen",
            body: "{inviter} hat dich eingeladen, {family} bei {app} mitzuverwalten. Melde dich mit der E-Mail-Adresse an, an die diese Einladung gesendet wurde.",
            action: "Einladung annehmen"
        },
        timeRequest: {
            subject: "{child} bittet bei {app} um {minutes} Minuten mehr",
            title: "{child} bittet um {minutes} Minuten mehr",
            body: "Die Bildschirmzeit von {child} ist aufgebraucht und {child} bittet um {minutes} Minuten mehr. Nutze einen der Buttons unten: Über die Anfrage kann nur einmal entschieden werden.",
            bodyOnDevice: "Die Bildschirmzeit von {child} auf {device} ist aufgebraucht und {child} bittet um {minutes} Minuten mehr. Nutze einen der Buttons unten: Über die Anfrage kann nur einmal entschieden werden.",
            expires: "Die Links laufen in {expiry} Minuten ab.",
            approve: "{minutes} Min. genehmigen",
            deny: "Anfrage ablehnen",
            dashboardAction: "Dieses Kind im Dashboard verwalten",
            approveLink: "Genehmigen ({minutes} Min.): {url}",
            denyLink: "Ablehnen: {url}"
        }
    },
    notifications: {
        devicePaired: {title: "Gerät gekoppelt", message: "{device} ist jetzt durch Saidatela geschützt.", messageWithChild: "{device} wurde {child} zugeordnet und ist jetzt durch Saidatela geschützt."},
        memberJoined: {title: "Erziehungsberechtigte Person beigetreten", message: "{name} ist deiner Familie beigetreten"},
        planChanged: {title: "Tarif aktualisiert", message: "Deine Familie nutzt jetzt den {plan}-Tarif."},
        aiAdviceDisabled: {
            title: "KI-Ratschläge deaktiviert",
            message: "In den letzten {weeks} Wochen wurde kein Ratschlag angewendet, daher wurden die Empfehlungen für die Kinder deaktiviert. Du kannst sie in den Kontoeinstellungen wieder aktivieren."
        },
        promoEnded: {
            title: "Kostenloses {promo} beendet",
            message: "Deine Familie nutzt jetzt den {plan}-Tarif: Nur {children} und {devices} pro Kind bleiben geschützt. Schließe ein Abo ab, um wieder alle zu schützen.",
            children: {one: "das erste Kind", other: "die ersten {count} Kinder"},
            devices: {one: "das erste Gerät", other: "die ersten {count} Geräte"}
        },
        codeUnlock: {
            title: "Schutz mit einem Freigabecode pausiert",
            message: "{device} wurde mit einem Freigabecode entsperrt. Der Schutz wird am {reactivateAt} automatisch wieder aktiviert.",
            messageManual: "{device} wurde mit einem Freigabecode entsperrt."
        },
        tampered: {
            title: "Schutz manipuliert",
            device_admin_removed: "Auf {device} wurde der Geräteadministrator deaktiviert. Bitte überprüfe das Gerät.",
            accessibility_disabled: "Auf {device} wurde der Bedienungshilfen-Dienst ausgeschaltet. Bitte überprüfe das Gerät.",
            authorization_revoked: "Auf {device} wurde die Bildschirmzeit-Berechtigung widerrufen. Bitte überprüfe das Gerät.",
            service_stopped: "Auf {device} wurde der Saidatela-Dienst beendet. Bitte überprüfe das Gerät."
        },
        bonusUsed: {
            title: "Zeitbonus genutzt",
            messageWeek: "{child} hat auf {device} einen Zeitbonus genutzt: {minutes} Minuten mehr ({used} von {count} diese Woche)",
            messageMonth: "{child} hat auf {device} einen Zeitbonus genutzt: {minutes} Minuten mehr ({used} von {count} diesen Monat)"
        },
        timeRequested: {title: "Extrazeit angefragt", message: "{child} bittet um {minutes} Minuten mehr"},
        timeApproved: {title: "Extrazeit genehmigt", message: "{child} hat {minutes} Minuten mehr bekommen ({by})", messageViaLink: "{child} hat {minutes} Minuten mehr bekommen (E-Mail-Link)"},
        timeDenied: {title: "Extrazeit abgelehnt", message: "Die Anfrage von {child} über {minutes} Minuten wurde abgelehnt ({by})", messageViaLink: "Die Anfrage von {child} über {minutes} Minuten wurde abgelehnt (E-Mail-Link)"}
    }
}

export default server
