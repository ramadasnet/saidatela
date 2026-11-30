// One parent with their family (redacted without support access consent).
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {getUserDetail} from "../../../utils/users"

export default defineEventHandler((event) => getUserDetail(event, routeUuid(event, "id")))
