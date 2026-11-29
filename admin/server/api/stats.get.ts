// Dashboard statistics.
import {defineEventHandler} from "h3"
import {statistics} from "../utils/stats"

export default defineEventHandler(() => statistics())
