// Build the child payload for the dashboard: configuration, devices, today's usage and known apps.
import type {ChildSummary} from "~~/shared/types/api"
import {effectiveDay, remainingSeconds, resolveChildAge} from "~~/shared/screen-time"
import {localDate} from "~~/shared/time"
import type {ChildDocument, DeviceDocument, FamilyDocument, Platform} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {listDevicesByChild, listChildren} from "../../data/records"
import {currentChildConfig} from "../devices/state"
import {serializeDevice} from "../devices/serialize"
import {entitledDeviceIds} from "../family/entitlement"
import {getUsage} from "../usage/usage"
import {getBonusStatus} from "./bonuses"

// Merge the installed app lists of all devices into one list with the platforms each app was seen on.
export function mergeInstalledApps(devices: DeviceDocument[]): ChildSummary["apps"] {
    const merged = new Map<string, {appId: string; name: string; platforms: Set<Platform>}>()
    for (const device of devices) {
        for (const app of device.apps ?? []) {
            const entry = merged.get(app.appId) ?? {appId: app.appId, name: app.name, platforms: new Set<Platform>()}
            entry.platforms.add(device.platform)
            if (app.name && (!entry.name || entry.name === entry.appId)) {
                entry.name = app.name
            }
            merged.set(app.appId, entry)
        }
    }
    return [...merged.values()].map((entry) => ({appId: entry.appId, name: entry.name, platforms: [...entry.platforms]})).sort((a, b) => a.name.localeCompare(b.name))
}

// Serialize one child with everything the dashboard needs.
export async function serializeChild(child: Doc<ChildDocument>, family: Doc<FamilyDocument>): Promise<ChildSummary> {
    const now = new Date()
    const today = localDate(now, family.timezone)
    const [config, devices, usage, entitled] = await Promise.all([currentChildConfig(child, today), listDevicesByChild(child._id), getUsage(child._id, today), entitledDeviceIds(family)])
    const bonuses = await getBonusStatus(child._id, config, today)
    const day = effectiveDay(config, today)
    const age = resolveChildAge(child, today)
    return {
        id: child._id,
        name: child.name,
        ...(age !== undefined ? {age} : {}),
        ...(child.birthYear !== undefined ? {birthYear: child.birthYear} : {}),
        ...(child.birthMonth !== undefined ? {birthMonth: child.birthMonth} : {}),
        color: child.color,
        config,
        devices: devices.map((device) => serializeDevice(device, undefined, now, entitled.has(device._id))),
        today: {
            date: today,
            weekday: day.weekday,
            dailyLimitMinutes: day.dailyLimitMinutes,
            window: day.window,
            holiday: day.holiday,
            usedSeconds: usage.usedSeconds,
            extraMinutes: usage.extraMinutes,
            remainingSeconds: remainingSeconds(day.dailyLimitMinutes, usage.extraMinutes, usage.usedSeconds)
        },
        apps: mergeInstalledApps(devices),
        bonuses,
        createdAt: child.createdAt.toISOString(),
        updatedAt: child.updatedAt.toISOString()
    }
}

// Serialize all children of a family.
export async function serializeChildren(family: Doc<FamilyDocument>): Promise<ChildSummary[]> {
    const children = await listChildren(family._id)
    return Promise.all(children.map((child) => serializeChild(child, family)))
}
