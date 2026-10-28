// Resolve the names parents use (children, devices, apps) and the dates they mean.
import {addDays, weekdayOfDate} from "~~/shared/time"
import {McpToolError} from "./errors"

export interface NamedItem {
    id: string
    name: string
}

export interface AppCandidate {
    appId: string
    name: string
}

export interface ResolvedApp {
    appIds: string[]
    label: string
}

export interface UsageRange {
    from: string
    to: string
    label: string
}

// Everyday names and the package or bundle ids the child apps report for them.
const knownApps: {name: string; aliases: string[]; appIds: string[]}[] = [
    {name: "YouTube", aliases: ["youtube"], appIds: ["com.google.android.youtube", "com.google.ios.youtube"]},
    {name: "WhatsApp", aliases: ["whatsapp", "whats app"], appIds: ["com.whatsapp", "net.whatsapp.WhatsApp"]},
    {name: "Instagram", aliases: ["instagram"], appIds: ["com.instagram.android", "com.burbn.instagram"]},
    {name: "TikTok", aliases: ["tiktok", "tik tok"], appIds: ["com.zhiliaoapp.musically"]},
    {name: "Snapchat", aliases: ["snapchat"], appIds: ["com.snapchat.android", "com.toyopagroup.picaboo"]},
    {name: "Facebook", aliases: ["facebook"], appIds: ["com.facebook.katana", "com.facebook.Facebook"]},
    {name: "Messenger", aliases: ["messenger", "facebook messenger"], appIds: ["com.facebook.orca", "com.facebook.Messenger"]},
    {name: "Chrome", aliases: ["chrome", "google chrome"], appIds: ["com.android.chrome", "com.google.chrome.ios"]},
    {name: "Netflix", aliases: ["netflix"], appIds: ["com.netflix.mediaclient", "com.netflix.Netflix"]},
    {name: "Spotify", aliases: ["spotify"], appIds: ["com.spotify.music", "com.spotify.client"]},
    {name: "Discord", aliases: ["discord"], appIds: ["com.discord", "com.hammerandchisel.discord"]}
]

const isoDate = /^\d{4}-\d{2}-\d{2}$/

// A YYYY-MM-DD string is a calendar date only when the UTC components round-trip unchanged.
export function isCalendarDate(value: string): boolean {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    if (!match) {
        return false
    }
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    const date = new Date(Date.UTC(year, month - 1, day))
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}
const weekdayIndex = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

// Compare labels the way a parent says them: case, apostrophes and extra spaces do not matter.
export function normalizeLabel(value: string): string {
    return value
        .trim()
        .toLowerCase()
        .replace(/['’]s\b/g, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
}

// Pick one device by the name a parent uses, scoped to a named child when `childQuery` is given.
// Otherwise it matches raw device names across the whole family first, so an exact "Pixel" wins
// over another child's "Pixel 2". Only when the raw names cannot decide (ambiguous or unknown) does
// the "Device (Child)" label retry the match — its error message names the choices the way a
// parent would say them.
export function resolveFamilyDevice(children: {id: string; name: string; devices: NamedItem[]}[], deviceQuery: string, childQuery?: string): {childId: string; deviceId: string} {
    if (childQuery !== undefined) {
        const child = resolveNamed(
            children.map((entry) => ({id: entry.id, name: entry.name})),
            childQuery,
            "child"
        )
        const devices = children.find((entry) => entry.id === child.id)!.devices
        return {childId: child.id, deviceId: resolveNamed(devices, deviceQuery, "device").id}
    }
    const ownerOf = (deviceId: string) => children.find((child) => child.devices.some((device) => device.id === deviceId))!.id
    try {
        const raw = children.flatMap((child) => child.devices.map((device) => ({id: device.id, name: device.name})))
        const match = resolveNamed(raw, deviceQuery, "device")
        return {childId: ownerOf(match.id), deviceId: match.id}
    } catch (error) {
        if (!(error instanceof McpToolError)) {
            throw error
        }
    }
    const labelled = children.flatMap((child) => child.devices.map((device) => ({id: device.id, name: `${device.name} (${child.name})`})))
    const match = resolveNamed(labelled, deviceQuery, "device")
    return {childId: ownerOf(match.id), deviceId: match.id}
}

// Pick the single child or device whose name matches the query.
export function resolveNamed(items: NamedItem[], query: string, kind: string): NamedItem {
    const needle = normalizeLabel(query)
    if (!needle) {
        throw new McpToolError(`A ${kind} name is required`)
    }
    const exact = items.filter((item) => normalizeLabel(item.name) === needle)
    if (exact.length === 1) {
        return exact[0]!
    }
    if (exact.length > 1) {
        throw new McpToolError(`More than one ${kind} is named "${query}": ${exact.map((item) => item.name).join(", ")}`)
    }
    const partial = items.filter((item) => normalizeLabel(item.name).includes(needle))
    if (partial.length === 1) {
        return partial[0]!
    }
    if (partial.length > 1) {
        throw new McpToolError(`"${query}" matches more than one ${kind}: ${partial.map((item) => item.name).join(", ")}`)
    }
    const known = items.map((item) => item.name).join(", ") || "none"
    const plural = kind === "child" ? "children" : `${kind}s`
    throw new McpToolError(`No ${kind} named "${query}". Known ${plural}: ${known}`)
}

// Resolve an app by the name a parent uses, then by a known package id if it is not installed yet.
export function resolveApps(installed: AppCandidate[], query: string): ResolvedApp {
    const needle = normalizeLabel(query)
    if (!needle) {
        throw new McpToolError("An app name is required")
    }
    const unique = new Map<string, AppCandidate>()
    for (const app of installed) {
        if (!unique.has(app.appId)) {
            unique.set(app.appId, {appId: app.appId, name: app.name || app.appId})
        }
    }
    const apps = [...unique.values()]
    const exact = apps.filter((app) => normalizeLabel(app.name) === needle || normalizeLabel(app.appId) === needle)
    if (exact.length > 0) {
        return {appIds: exact.map((app) => app.appId), label: exact[0]!.name}
    }
    const known = knownApps.find((entry) => normalizeLabel(entry.name) === needle || entry.aliases.some((alias) => normalizeLabel(alias) === needle))
    if (known) {
        const present = apps.filter((app) => known.appIds.includes(app.appId))
        if (present.length > 0) {
            return {appIds: present.map((app) => app.appId), label: present[0]!.name || known.name}
        }
        return {appIds: [...known.appIds], label: known.name}
    }
    const partial = apps.filter((app) => normalizeLabel(app.name).includes(needle) || normalizeLabel(app.appId).includes(needle))
    const partialNames = [...new Set(partial.map((app) => normalizeLabel(app.name)))]
    if (partialNames.length === 1) {
        return {appIds: partial.map((app) => app.appId), label: partial[0]!.name}
    }
    if (partialNames.length > 1) {
        const names = [...new Set(partial.map((app) => app.name))].join(", ")
        throw new McpToolError(`"${query}" matches more than one app: ${names}`)
    }
    const listed = apps.map((app) => app.name).join(", ") || "none yet"
    throw new McpToolError(`No app named "${query}" on this child's devices. Installed apps: ${listed}`)
}

// Turn a relative period or explicit dates into an inclusive local date range. At most 90 days.
export function resolveUsageRange(today: string, input: {period?: string; from?: string; to?: string}): UsageRange {
    const from = input.from?.trim()
    const to = input.to?.trim()
    if ((from && !isoDate.test(from)) || (to && !isoDate.test(to))) {
        throw new McpToolError("Dates must be YYYY-MM-DD")
    }
    if ((from && !isCalendarDate(from)) || (to && !isCalendarDate(to))) {
        throw new McpToolError("That date does not exist")
    }
    if (from || to) {
        const start = from || to!
        const end = to || from!
        if (start > end) {
            throw new McpToolError("The start date must be on or before the end date")
        }
        assertSpan(start, end)
        return {from: start, to: end, label: start === end ? start : `${start} to ${end}`}
    }
    const period = input.period ?? "today"
    if (period === "today") {
        return {from: today, to: today, label: today}
    }
    if (period === "yesterday") {
        const date = addDays(today, -1)
        return {from: date, to: date, label: date}
    }
    if (period === "last_7_days") {
        const start = addDays(today, -6)
        return {from: start, to: today, label: `${start} to ${today}`}
    }
    if (period === "last_week") {
        const index = weekdayIndex.indexOf(weekdayOfDate(today))
        const thisMonday = addDays(today, -index)
        const start = addDays(thisMonday, -7)
        const end = addDays(thisMonday, -1)
        return {from: start, to: end, label: `${start} to ${end}`}
    }
    throw new McpToolError("period must be one of today, yesterday, last_7_days, last_week")
}

// Reject ranges the usage history is not prepared to scan.
function assertSpan(from: string, to: string): void {
    let count = 1
    let cursor = from
    while (cursor < to) {
        cursor = addDays(cursor, 1)
        count += 1
        if (count > 90) {
            throw new McpToolError("Date ranges can cover at most 90 days")
        }
    }
}
