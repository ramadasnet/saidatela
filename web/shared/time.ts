// Timezone aware date helpers. Every family has an IANA timezone and all local dates and clock times
// (YYYY-MM-DD, HH:MM) are expressed in that timezone.
import type {ClockWindow, Weekday} from "./types/domain"

const weekdayByIntl: Record<string, Weekday> = {Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat", Sun: "sun"}
const formatterCache = new Map<string, Intl.DateTimeFormat>()

// Cache one formatter per timezone, they are expensive to build.
function formatter(timezone: string): Intl.DateTimeFormat {
    let cached = formatterCache.get(timezone)
    if (!cached) {
        cached = new Intl.DateTimeFormat("en-GB", {timeZone: timezone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false})
        formatterCache.set(timezone, cached)
    }
    return cached
}

// Break an instant into its local components for the given timezone.
export function localParts(date: Date, timezone: string): {date: string; clock: string; weekday: Weekday; minutes: number} {
    const parts = Object.fromEntries(
        formatter(timezone)
            .formatToParts(date)
            .map((part) => [part.type, part.value])
    )
    const hour = parts.hour === "24" ? "00" : parts.hour
    return {
        date: `${parts.year}-${parts.month}-${parts.day}`,
        clock: `${hour}:${parts.minute}`,
        weekday: weekdayByIntl[parts.weekday!] ?? "mon",
        minutes: Number(hour) * 60 + Number(parts.minute)
    }
}

// Return the local YYYY-MM-DD for an instant.
export function localDate(date: Date, timezone: string): string {
    return localParts(date, timezone).date
}

// The instant's wall clock in `timezone`, read as a UTC timestamp (hour 24 rolls into the next day).
function wallClockAsUtc(date: Date, timezone: string): number {
    const parts = Object.fromEntries(
        formatter(timezone)
            .formatToParts(date)
            .map((part) => [part.type, part.value])
    )
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second))
}

// Seconds elapsed since local midnight in the given timezone. This is the real duration from the
// start of the local date, not the wall-clock reading: a spring-forward day has one hour less and a
// fall-back day one hour more, and reported screen time is bounded by the time that actually passed.
export function secondsSinceLocalMidnight(date: Date, timezone: string): number {
    const [year, month, day] = localParts(date, timezone).date.split("-").map(Number)
    let midnight = Date.UTC(year!, month! - 1, day!)
    // Two passes settle the offset when midnight and `date` sit on different sides of a DST change.
    for (let pass = 0; pass < 2; pass++) {
        const offset = wallClockAsUtc(new Date(midnight), timezone) - midnight
        midnight = Date.UTC(year!, month! - 1, day!) - offset
    }
    return Math.max(0, Math.round((date.getTime() - midnight) / 1000))
}

// Validate an IANA timezone name.
export function isValidTimezone(timezone: string): boolean {
    try {
        new Intl.DateTimeFormat("en-US", {timeZone: timezone})
        return true
    } catch {
        return false
    }
}

// Convert HH:MM into minutes since midnight.
export function clockToMinutes(clock: string): number {
    const [hours, minutes] = clock.split(":").map(Number)
    return (hours ?? 0) * 60 + (minutes ?? 0)
}

// Convert minutes since midnight into HH:MM.
export function minutesToClock(total: number): string {
    const normalized = ((total % 1440) + 1440) % 1440
    return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`
}

// Whether a clock time (in minutes) falls inside a window. Windows ending before they start span midnight.
export function isWithinWindow(minutes: number, window: ClockWindow): boolean {
    const start = clockToMinutes(window.start)
    const end = clockToMinutes(window.end)
    if (start === end) {
        return true
    }
    return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end
}

// Minutes until the window closes, or null when the time is outside the window.
export function minutesUntilWindowEnd(minutes: number, window: ClockWindow): number | null {
    if (!isWithinWindow(minutes, window)) {
        return null
    }
    const end = clockToMinutes(window.end)
    return end > minutes ? end - minutes : end + 1440 - minutes
}

// Compare two YYYY-MM-DD strings (lexicographic order is chronological).
export function isDateBetween(date: string, start: string, end: string): boolean {
    return date >= start && date <= end
}

// Weekday index (Monday = 0) for a local date string.
export function weekdayOfDate(date: string): Weekday {
    const [year, month, day] = date.split("-").map(Number)
    const utc = new Date(Date.UTC(year!, month! - 1, day!))
    const index = (utc.getUTCDay() + 6) % 7
    return (["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as Weekday[])[index]!
}

// Add days to a YYYY-MM-DD string.
export function addDays(date: string, days: number): string {
    const [year, month, day] = date.split("-").map(Number)
    const utc = new Date(Date.UTC(year!, month! - 1, day! + days))
    return utc.toISOString().slice(0, 10)
}

// Format seconds as "1h 20m" for the dashboard.
export function formatDuration(seconds: number): string {
    const total = Math.max(0, Math.round(seconds / 60))
    const hours = Math.floor(total / 60)
    const minutes = total % 60
    if (hours === 0) {
        return `${minutes}m`
    }
    return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}
