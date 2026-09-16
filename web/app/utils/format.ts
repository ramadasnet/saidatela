// Formatting helpers for the dashboard.
import {formatDuration} from "~~/shared/time"

export {formatDuration}

// Relative time such as "3 minutes ago".
export function timeAgo(value: string | Date | undefined | null): string {
    if (!value) {
        return "never"
    }
    const date = typeof value === "string" ? new Date(value) : value
    const seconds = Math.round((Date.now() - date.getTime()) / 1000)
    if (seconds < 45) {
        return "just now"
    }
    const minutes = Math.round(seconds / 60)
    if (minutes < 60) {
        return `${minutes} min ago`
    }
    const hours = Math.round(minutes / 60)
    if (hours < 24) {
        return `${hours} h ago`
    }
    const days = Math.round(hours / 24)
    return days === 1 ? "yesterday" : `${days} days ago`
}

// Short date-time string in the browser locale.
export function formatDateTime(value: string | Date | undefined | null): string {
    if (!value) {
        return ""
    }
    const date = typeof value === "string" ? new Date(value) : value
    return date.toLocaleString(undefined, {dateStyle: "medium", timeStyle: "short"})
}

// Minutes as "2h 30m" or "Unlimited".
export function formatLimit(minutes: number | null | undefined): string {
    return minutes === null || minutes === undefined ? "Unlimited" : formatDuration(minutes * 60)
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
