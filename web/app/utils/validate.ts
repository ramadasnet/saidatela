// Inline validation for the screen-time editors. Errors are message keys (dashboard.validation.*),
// translated by the editors, which may prefix them with the weekday or schedule they refer to.
import type {MessageKey} from "~~/shared/i18n"

// HH:MM, 00:00 through 23:59. Empty and partial values are rejected before they reach the server.
const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/

// A daily limit of hours + minutes must fit in a single day (matches the server's 1440 minute cap).
// Cleared number inputs arrive as an empty string (`v-model.number`), which arithmetic would treat
// as zero and silently save a limit that blocks the whole day.
export function limitError(hours: number, minutes: number): MessageKey | "" {
    if (typeof hours !== "number" || typeof minutes !== "number" || !Number.isFinite(hours) || !Number.isFinite(minutes)) {
        return "dashboard.validation.limitMissing"
    }
    const total = hours * 60 + minutes
    return total < 0 || total > 1440 ? "dashboard.validation.limitRange" : ""
}

// A time range needs both ends and a non-empty span. Ranges ending before they start span midnight
// and stay valid (see isWithinWindow in shared/time.ts); only start === end is meaningless.
export function windowError(start: string, end: string): MessageKey | "" {
    if (!clockPattern.test(start) || !clockPattern.test(end)) {
        return "dashboard.validation.windowMissing"
    }
    return start === end ? "dashboard.validation.windowEmpty" : ""
}
