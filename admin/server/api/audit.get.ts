// Admin audit log.
import {defineEventHandler} from "h3"
import {listAudit} from "../utils/store"

export default defineEventHandler((event) => listAudit(event))
