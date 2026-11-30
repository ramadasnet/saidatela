// Passed to Bun with --preload by the dev, start and Docker commands, before settings are read.
// Points SetMeUp at the web app's settings, keeps the Infisical connection for the settings editor
// (the web loader deletes the client secret from the environment), then loads the Infisical secrets.
import path from "node:path"
import {fileURLToPath} from "node:url"
import {infisicalLoadedKeysEnv, loadInfisicalSecrets} from "../../web/server/utils/infisical"
import {captureInfisicalConnection} from "./utils/infisical"

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web")
process.env.SDT_SETTINGS_DIR ||= webDir
// The local SQLite path in the settings is relative to the web app; share its database in development.
if ((process.env.APP_ENV || process.env.NODE_ENV) !== "production") {
    process.env.SDT_database_localPath ||= path.join(webDir, "data/saidatela.sqlite")
}

captureInfisicalConnection()
if (!process.env[infisicalLoadedKeysEnv]) {
    const loadedKeys = await loadInfisicalSecrets()
    if (process.env.SDT_INFISICAL_CLIENT_ID) {
        process.env[infisicalLoadedKeysEnv] = JSON.stringify(loadedKeys)
    }
}
