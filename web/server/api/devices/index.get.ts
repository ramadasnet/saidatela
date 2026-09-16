// List every device of the family (used by the map).
import type {ObjectId} from "mongodb"
import type {DeviceDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {requireAuth} from "../../domain/auth/session"
import {serializeDevice} from "../../domain/devices/serialize"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const db = await collections()
    const devices = (await db.devices.find({familyId: family._id}).sort({createdAt: 1}).toArray()) as (DeviceDocument & {_id: ObjectId})[]
    return devices.map((device) => serializeDevice(device))
})
