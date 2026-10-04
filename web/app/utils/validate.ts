// Inline validation for the screen-time editors. Messages are plain sentences so they can be
// prefixed with the weekday or schedule they refer to.

// A daily limit of hours + minutes must fit in a single day (matches the server's 1440 minute cap).
export function limitError(hours: number, minutes: number): string {
    const total = hours * 60 + minutes
    return total < 0 || total > 1440 ? "the daily limit must be between 0 and 24 hours." : ""
}

// A time range needs a non-empty span. Ranges ending before they start span midnight and stay valid
// (see isWithinWindow in shared/time.ts); only start === end is meaningless and must be rejected.
export function windowError(start: string, end: string): string {
    return start === end ? "the end time must differ from the start time; ranges that cross midnight are allowed." : ""
}
