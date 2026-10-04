// Turn stored usage into the sentences the assistant reads back to a parent.
import type {ChildConfig} from "~~/shared/types/domain"
import {addDays, formatDuration} from "~~/shared/time"
import {applyConfigPatch} from "../children/config"
import {McpToolError} from "./errors"
import type {UsageRange} from "./resolve"

export interface UsageDayTotal {
    date: string
    usedSeconds: number
}

// One row per local date, including days with no stored usage.
export function screenTimeDays(stored: {date: string; devices?: Record<string, number>}[], from: string, to: string): UsageDayTotal[] {
    const byDate = new Map(stored.map((day) => [day.date, Object.values(day.devices ?? {}).reduce((sum, seconds) => sum + seconds, 0)]))
    const result: UsageDayTotal[] = []
    for (let date = from; date <= to; date = addDays(date, 1)) {
        result.push({date, usedSeconds: byDate.get(date) ?? 0})
    }
    return result
}

// Sum per-device counters across the range and attach the names parents know.
export function screenTimeByDevice(stored: {devices?: Record<string, number>}[], names: Map<string, string>): {name: string; usedSeconds: number}[] {
    const totals = new Map<string, number>()
    for (const day of stored) {
        for (const [id, seconds] of Object.entries(day.devices ?? {})) {
            totals.set(id, (totals.get(id) ?? 0) + seconds)
        }
    }
    return [...totals.entries()].map(([id, usedSeconds]) => ({name: names.get(id) ?? "Removed device", usedSeconds})).sort((left, right) => right.usedSeconds - left.usedSeconds || left.name.localeCompare(right.name))
}

// Screen-time answer for one child.
export function describeScreenTime(childName: string, range: UsageRange, days: UsageDayTotal[], devices: {name: string; usedSeconds: number}[]): string {
    const total = days.reduce((sum, day) => sum + day.usedSeconds, 0)
    const when = range.from === range.to ? `on ${range.label}` : `from ${range.label}`
    const lines = [`${childName} used ${formatDuration(total)} of screen time ${when}.`, ...days.map((day) => `- ${day.date}: ${formatDuration(day.usedSeconds)}`)]
    if (devices.length > 0) {
        lines.push("By device:")
        for (const device of devices) {
            lines.push(`- ${device.name}: ${formatDuration(device.usedSeconds)}`)
        }
    }
    return lines.join("\n")
}

// Per-app answer for one child.
export function describeAppUsage(childName: string, appLabel: string, range: UsageRange, days: UsageDayTotal[]): string {
    const total = days.reduce((sum, day) => sum + day.usedSeconds, 0)
    const when = range.from === range.to ? `on ${range.label}` : `from ${range.label}`
    const lines = [`${childName} spent ${formatDuration(total)} on ${appLabel} ${when}.`]
    if (range.from !== range.to) {
        for (const day of days) {
            lines.push(`- ${day.date}: ${formatDuration(day.usedSeconds)}`)
        }
    }
    if (total === 0) {
        lines.push("No per-app usage has been reported for that app in this range.")
    }
    return lines.join("\n")
}

// Set the block policy for each resolved app id, leaving other policies in place.
export function withAppsBlocked(config: ChildConfig, appIds: string[]): ChildConfig {
    const blocked = new Set(appIds)
    const apps = config.apps.filter((entry) => !blocked.has(entry.appId))
    for (const appId of appIds) {
        apps.push({appId, policy: "block"})
    }
    return applyConfigPatch(config, {apps})
}

export interface ConfigRevision {
    config: ChildConfig
    updatedAt: Date
}

// Save a block with compare-and-swap on updatedAt so a concurrent block is not overwritten.
export async function commitAppsBlocked(appIds: string[], read: () => Promise<ConfigRevision | null>, write: (config: ChildConfig, expectedUpdatedAt: Date, now: Date) => Promise<boolean>): Promise<ChildConfig> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const current = await read()
        if (!current) {
            throw new McpToolError("This child no longer exists")
        }
        const next = withAppsBlocked(current.config, appIds)
        const now = new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1))
        if (await write(next, current.updatedAt, now)) {
            return next
        }
    }
    throw new McpToolError("The child's rules changed while saving the block. Try again.")
}

// Timeline payload for an assistant block.
export function appBlockedEventData(label: string, appIds: string[], by: string): Record<string, unknown> {
    return {name: label, appId: appIds.join(", "), by, source: "mcp"}
}

// Timeline payload for an assistant allow-all.
export function appsAllowedEventData(until: Date, by: string): Record<string, unknown> {
    return {until: until.toISOString(), by, source: "mcp"}
}
