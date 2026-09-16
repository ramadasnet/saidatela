// Build the child payload for the dashboard: configuration, devices, today's usage and known apps.
import type {ObjectId} from "mongodb"
import type {ChildSummary} from "~~/shared/types/api"
import {effectiveDay, remainingSeconds} from "~~/shared/screen-time"
import {localDate} from "~~/shared/time"
import type {ChildDocument, DeviceDocument, FamilyDocument, Platform} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {currentChildConfig} from "../devices/state"
import {serializeDevice} from "../devices/serialize"
import {getUsage} from "../usage/usage"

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
export async function serializeChild(child: ChildDocument & {_id: ObjectId}, family: FamilyDocument): Promise<ChildSummary> {
    const db = await collections()
    const today = localDate(new Date(), family.timezone)
    const [config, devices, usage] = await Promise.all([currentChildConfig(child, today), db.devices.find({childId: child._id}).sort({createdAt: 1}).toArray(), getUsage(child._id, today)])
    const day = effectiveDay(config, today)
    return {
        id: child._id.toHexString(),
        name: child.name,
        color: child.color,
        config,
        devices: devices.map((device) => serializeDevice(device as DeviceDocument & {_id: ObjectId})),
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
        createdAt: child.createdAt.toISOString(),
        updatedAt: child.updatedAt.toISOString()
    }
}

// Serialize all children of a family.
export async function serializeChildren(family: FamilyDocument & {_id: ObjectId}): Promise<ChildSummary[]> {
    const db = await collections()
    const children = (await db.children.find({familyId: family._id}).sort({createdAt: 1}).toArray()) as (ChildDocument & {_id: ObjectId})[]
    return Promise.all(children.map((child) => serializeChild(child, family)))
}
