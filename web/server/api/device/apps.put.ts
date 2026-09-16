// Replace the list of installed apps of a device and emit app_installed events for new ones.
import {z} from "zod"
import {collections} from "../../data/collections"
import {requireDevice} from "../../domain/devices/auth"
import {recordEvents} from "../../domain/events/record"
import logger from "../../utils/logger"

const bodySchema = z.object({
    apps: z.array(z.object({appId: z.string().trim().min(1).max(200), name: z.string().trim().max(120).default(""), version: z.string().max(60).optional()})).max(2000)
})

export default defineEventHandler(async (event) => {
    const {device, family} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const unique = new Map(body.apps.map((app) => [app.appId, {appId: app.appId, name: app.name || app.appId, version: app.version}]))
    const apps = [...unique.values()]
    const known = new Set((device.apps ?? []).map((app) => app.appId))
    // The very first sync after pairing describes the existing apps, so it does not produce install events.
    const installed = device.appsSyncedAt ? apps.filter((app) => !known.has(app.appId)) : []
    const now = new Date()
    const db = await collections()
    await db.devices.updateOne({_id: device._id}, {$set: {apps, appsSyncedAt: now, updatedAt: now}})
    if (installed.length) {
        await recordEvents(
            family._id,
            device.childId,
            installed.map((app) => ({type: "app_installed" as const, deviceId: device._id, at: now, data: {appId: app.appId, name: app.name}}))
        )
    }
    logger.info("Device.apps", `Device ${device._id.toHexString()}`, `${apps.length} apps`, installed.length ? `${installed.length} installed` : "")
    return {count: apps.length, installed: installed.map((app) => app.appId)}
})
