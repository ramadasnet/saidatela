// The child uses one of the time bonuses the guardians granted (block screen, allowance exhausted).
import {localDate} from "~~/shared/time"
import {useBonus} from "../../domain/children/bonuses"
import {requireDevice} from "../../domain/devices/auth"
import {buildDeviceState, currentChildConfig} from "../../domain/devices/state"
import {enqueueForChild} from "../../domain/devices/commands"
import {isDeviceEntitled} from "../../domain/family/entitlement"

export default defineEventHandler(async (event) => {
    const {device, child, family} = await requireDevice(event)
    // A device the plan does not cover enforces nothing, so it has no bonuses either.
    const config = (await isDeviceEntitled(family, device._id)) ? await currentChildConfig(child, localDate(new Date(), family.timezone)) : null
    await useBonus(family, child, device, config?.bonuses ?? null)
    // The other devices of the child pick up the new allowance right away.
    event.waitUntil(enqueueForChild(child._id, "sync"))
    setResponseStatus(event, 201)
    return buildDeviceState(device, child, family)
})
