// German texts shared by the whole website and dashboard.
import type {Messages} from "../en"

const common: Messages["common"] = {
    language: "Sprache",
    loading: "Wird geladen…",
    soon: "bald",
    tagline: "Schütze die Geräte deiner Kinder",
    weekdays: {mon: "Montag", tue: "Dienstag", wed: "Mittwoch", thu: "Donnerstag", fri: "Freitag", sat: "Samstag", sun: "Sonntag"},
    weekdaysShort: {mon: "Mo", tue: "Di", wed: "Mi", thu: "Do", fri: "Fr", sat: "Sa", sun: "So"},
    time: {
        never: "nie",
        justNow: "gerade eben",
        minutesAgo: "vor {count} Min.",
        hoursAgo: "vor {count} Std.",
        yesterday: "gestern",
        daysAgo: {one: "vor {count} Tag", other: "vor {count} Tagen"},
        unlimited: "Unbegrenzt",
        minutes: {one: "{count} Minute", other: "{count} Minuten"},
        minutesShort: "{count} Min.",
        perYear: "{price}/Jahr"
    },
    errors: {
        generic: "Etwas ist schiefgelaufen"
    }
}

export default common
