// Configure structured, secret-masking application logging with anyhow.
import logger from "anyhow"
import {getSettings} from "./settings"

const settings = getSettings()

logger.setup("console")
logger.setOptions({
    appName: settings.app.name,
    timestamp: settings.logging.timestamp,
    levelOnConsole: true,
    levels: levelsFrom(settings.logging.level),
    preprocessors: ["friendlyErrors", "maskSecrets"],
    preprocessorOptions: {
        maskedFields: ["authorization", "clientSecret", "sessionSecret", "secretKey", "webhookSecret", "password", "deviceToken", "tokenHash", "codeHash", "pushToken", "token", "apiToken", "code", "pin", "private_key", "serviceAccount"]
    },
    uncaughtExceptions: true,
    unhandledRejections: true
})

// Emit one JSON line per log entry when JSON logging is enabled (cloud log collectors).
if (settings.logging.json) {
    logger.setOptions({levelOnConsole: false})
    logger.setup({
        name: "gcloud",
        log(level: string, message: string) {
            const severity = level.toUpperCase() === "WARN" ? "WARNING" : level.toUpperCase()
            console.log(JSON.stringify({severity, message, time: new Date().toISOString()}))
        }
    })
}

// Translate the minimum level into the list of enabled anyhow levels.
function levelsFrom(minimum: string): string[] {
    const all = ["debug", "info", "warn", "error"]
    return all.slice(Math.max(0, all.indexOf(minimum)))
}

export default logger
