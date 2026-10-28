// List every device of the family (used by the map).
import {requireAuth} from "../../domain/auth/session"
import {listFamilyDevices} from "../../domain/devices/manage"

export default defineEventHandler(async (event) => {
    return listFamilyDevices(await requireAuth(event))
})
