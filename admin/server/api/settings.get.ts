// Editable settings stored in Infisical.
import {defineEventHandler} from "h3"
import {getSettingsView} from "../utils/settings"

export default defineEventHandler(() => getSettingsView())
