// Passed to Bun with --preload by the dev, start and Docker commands, before settings are read.
// Points SetMeUp at the web app's settings, keeps the Infisical connection for the settings editor
// (the web loader deletes the client secret from the environment), then loads the Infisical secrets.
import path from "node:path"
import {fileURLToPath} from "node:url"
import {preloadInfisical} from "../../web/server/utils/infisical"
import {captureInfisicalConnection} from "./utils/infisical"

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web")
process.env.SDT_SETTINGS_DIR ||= webDir
captureInfisicalConnection()
await preloadInfisical()
