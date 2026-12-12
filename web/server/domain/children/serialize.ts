// Build the child payload for the dashboard: configuration, devices, today's usage and known apps.
import type {ChildSummary} from "~~/shared/types/api"
import {effectiveDay, remainingSeconds, resolveChildAge, windowReopensAt} from "~~/shared/screen-time"
import {localDate} from "~~/shared/time"
import type {ChildDocument, DeviceDocument, FamilyDocument, Platform} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {listChildren, listDevicesByChild, listDevicesByFamily, listFamilyUsageForDay} from "../../data/records"
import {currentChildConfig} from "../devices/state"
import {serializeDevice} from "../devices/serialize"
import {entitledDeviceIds, planLimits, rankEntitledDevices} from "../family/entitlement"
import {getUsage, totalsOf, type UsageTotals} from "../usage/usage"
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
    return childSummary(child, config, devices, usage, entitled, now, today, family.timezone)
}

async function childSummary(child: Doc<ChildDocument>, config: ChildDocument["config"], devices: Doc<DeviceDocument>[], usage: UsageTotals, entitled: Set<string>, now: Date, today: string, timezone: string): Promise<ChildSummary> {
    const bonuses = await getBonusStatus(child._id, config, today)
    const day = effectiveDay(config, today)
    const age = resolveChildAge(child, today)
    const serializedDevices = devices.map((device) => serializeDevice(device, undefined, now, entitled.has(device._id)))
    return {
        id: child._id,
        name: child.name,
        ...(age !== undefined ? {age} : {}),
        ...(child.birthYear !== undefined ? {birthYear: child.birthYear} : {}),
        ...(child.birthMonth !== undefined ? {birthMonth: child.birthMonth} : {}),
        color: child.color,
        config,
        devices: serializedDevices,
        today: {
            date: today,
            weekday: day.weekday,
            dailyLimitMinutes: day.dailyLimitMinutes,
            window: day.window,
            holiday: day.holiday,
            usedSeconds: usage.usedSeconds,
            extraMinutes: usage.extraMinutes,
            remainingSeconds: remainingSeconds(day.dailyLimitMinutes, usage.extraMinutes, usage.usedSeconds),
            blockedUntil: serializedDevices.some((device) => device.status === "active" && entitled.has(device.id) && device.protection.active) ? windowReopensAt(config, now, timezone) : null
        },
        apps: mergeInstalledApps(devices),
        bonuses,
        createdAt: child.createdAt.toISOString(),
        updatedAt: child.updatedAt.toISOString()
    }
}

// Serialize all children of a family.
export async function serializeChildren(family: Doc<FamilyDocument>): Promise<ChildSummary[]> {
    const now = new Date()
    const today = localDate(now, family.timezone)
    const [children, devices, usage] = await Promise.all([listChildren(family._id), listDevicesByFamily(family._id), listFamilyUsageForDay(family._id, today)])
    const limits = planLimits(family)
    const covered = children.slice(0, limits.children).map((child) => child._id)
    const active = devices.filter((device) => device.status === "active").map((device) => ({id: device._id, childId: device.childId}))
    const entitled = rankEntitledDevices(limits.devicesPerChild, covered, active)
    const devicesByChild = new Map<string, Doc<DeviceDocument>[]>()
    for (const device of devices) {
        const grouped = devicesByChild.get(device.childId) ?? []
        grouped.push(device)
        devicesByChild.set(device.childId, grouped)
    }
    const usageByChild = new Map(usage.map((day) => [day.childId, day]))
    return Promise.all(
        children.map(async (child) => {
            const config = await currentChildConfig(child, today)
            return childSummary(child, config, devicesByChild.get(child._id) ?? [], totalsOf(usageByChild.get(child._id) ?? null, today), entitled, now, today, family.timezone)
        })
    )
}
