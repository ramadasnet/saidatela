// Formatting helpers for the dashboard. Language dependent formatters (relative time, dates, limits,
// prices) live on useI18n().
import {formatDuration, localDate} from "~~/shared/time"

export {formatDuration}

// Today's YYYY-MM-DD in the family timezone (the browser's own until the family is known), matching the server's reference date.
export function familyToday(timezone?: string, now = new Date()): string {
    return localDate(now, timezone || Intl.DateTimeFormat().resolvedOptions().timeZone)
}

// Initials for a child avatar.
export function initials(name: string): string {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]!.toUpperCase())
        .join("")
}
