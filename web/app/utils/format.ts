// Formatting helpers for the dashboard. Language dependent formatters (relative time, dates, limits,
// prices) live on useI18n().
import {formatDuration} from "~~/shared/time"

export {formatDuration}

// Initials for a child avatar.
export function initials(name: string): string {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]!.toUpperCase())
        .join("")
}
