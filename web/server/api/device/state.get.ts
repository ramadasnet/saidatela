// Return the full device state (configuration, allowance, protection, commands).
import {requireDevice} from "../../domain/devices/auth"
import {buildDeviceState} from "../../domain/devices/state"

export default defineEventHandler(async (event) => {
    const {device, child, family} = await requireDevice(event)
    return buildDeviceState(device, child, family)
})
