// Save settings to Infisical.
import {defineEventHandler} from "h3"
import {updateSettings} from "../utils/settings"

export default defineEventHandler((event) => updateSettings(event))
