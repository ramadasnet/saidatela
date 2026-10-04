// Inline validation for the screen-time editors. Messages are plain sentences so they can be
// prefixed with the weekday or schedule they refer to.

// HH:MM, 00:00 through 23:59. Empty and partial values are rejected before they reach the server.
const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/

// A daily limit of hours + minutes must fit in a single day (matches the server's 1440 minute cap).
// Cleared number inputs arrive as an empty string (`v-model.number`), which arithmetic would treat
// as zero and silently save a limit that blocks the whole day.
export function limitError(hours: number, minutes: number): string {
    if (typeof hours !== "number" || typeof minutes !== "number" || !Number.isFinite(hours) || !Number.isFinite(minutes)) {
        return "enter the hours and minutes of the daily limit."
    }
    const total = hours * 60 + minutes
    return total < 0 || total > 1440 ? "the daily limit must be between 0 and 24 hours." : ""
}

// A time range needs both ends and a non-empty span. Ranges ending before they start span midnight
// and stay valid (see isWithinWindow in shared/time.ts); only start === end is meaningless.
export function windowError(start: string, end: string): string {
    if (!clockPattern.test(start) || !clockPattern.test(end)) {
        return "enter both a start and an end time."
    }
    return start === end ? "the end time must differ from the start time; ranges that cross midnight are allowed." : ""
}
