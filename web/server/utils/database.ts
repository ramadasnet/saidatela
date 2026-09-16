// Manage the shared MongoDB client and application database handle.
// Works with MongoDB, Cloud Firestore (MongoDB compatibility) and Amazon DocumentDB.
import {MongoClient, type Db} from "mongodb"
import logger from "./logger"
import {getSettings, requireSetting} from "./settings"

let client: MongoClient | undefined
let database: Db | undefined

// Connect lazily and reuse the database handle for all requests.
export async function getDatabase(): Promise<Db> {
    if (database) {
        return database
    }

    const settings = getSettings().database
    logger.info("Database.connect", `Database ${settings.name}`)
    client = new MongoClient(requireSetting(settings.uri, "database.uri"), {
        appName: "chapperone",
        // Optional fields set to undefined are omitted instead of being stored as null.
        ignoreUndefined: true,
        maxPoolSize: settings.maxPoolSize,
        minPoolSize: settings.minPoolSize,
        serverSelectionTimeoutMS: settings.serverSelectionTimeoutMS
    })
    try {
        await client.connect()
        database = client.db(settings.name)
        logger.info("Database.connect", `Connected to database ${settings.name}`)
        return database
    } catch (error) {
        logger.error("Database.connect", error, `Failed to connect to database ${settings.name}`)
        await client.close().catch(() => undefined)
        client = undefined
        throw error
    }
}

// Close the MongoDB client and clear cached connection state.
export async function closeDatabase(): Promise<void> {
    if (client) {
        logger.info("Database.close", "Closing MongoDB connection")
    }
    await client?.close()
    client = undefined
    database = undefined
}
