// One-off: create the app store review family (Max plan without Stripe, one child) owned by the shared
// guardian, then print the review.* settings to store in Infisical or settings.secret.json.
// Usage (from web/): bun scripts/create-review-family.ts <guardian email> [child name] (asks before writing)
// Writes to the database of the loaded settings (development by default): for production D1 run it with
// APP_ENV=production SDT_INFISICAL_ENVIRONMENT=prod.
import {z} from "zod"
import {defaultChildConfig} from "../shared/screen-time"
import {createId} from "../server/data/ids"
import {findUserByEmail, insertChild, insertFamily, insertUser} from "../server/data/records"
import {closeDatabase} from "../server/data/sql"
import {generateShortCode} from "../server/utils/codes"
import {getSettings} from "../server/utils/settings"

const [email, childName = "Alex"] = process.argv.slice(2).map((arg) => arg.trim())
const parsedEmail = z.email().safeParse(email)
if (!parsedEmail.success) {
    console.error("Usage: bun scripts/create-review-family.ts <guardian email> [child name]")
    process.exit(1)
}
const guardianEmail = parsedEmail.data.toLowerCase()
const settings = getSettings()
const {d1, sqlite} = settings.database
console.log(`Database: ${d1.databaseId ? `D1 ${d1.databaseId}` : `SQLite ${sqlite.path}`}`)

// A user belongs to exactly one family, so the guardian must be a brand new account.
if (await findUserByEmail(guardianEmail)) {
    console.error(`${guardianEmail} already has an account (and a family): use another address, for example a +alias`)
    process.exit(1)
}

// Nothing is written before the target database is confirmed.
if (!confirm(`Create the review family owned by ${guardianEmail} in this database?`)) {
    console.log("Aborted, nothing was written")
    await closeDatabase()
    process.exit(0)
}

const now = new Date()
const userId = createId()
const familyId = createId()
// Max through a Stripe-less "active" status: no webhook or job ever touches a family without a subscription id.
await insertFamily({_id: familyId, name: "App Review", ownerUserId: userId, timezone: "UTC", plan: "max", stripeSubscriptionStatus: "active", createdAt: now, updatedAt: now})
await insertUser({_id: userId, email: guardianEmail, displayName: "App Review", familyId, providers: [], preferences: {}, createdAt: now, updatedAt: now})
const {dailyLimitMinutes, window} = settings.screenTime.defaults
await insertChild({_id: createId(), familyId, name: childName, color: "#2f5bea", config: defaultChildConfig(dailyLimitMinutes, window), createdAt: now, updatedAt: now})
await closeDatabase()

const pairingCode = generateShortCode()
console.log(`Created family ${familyId} owned by ${guardianEmail} (user ${userId}) with child ${childName}`)
console.log("Settings to add (Infisical names, or the review block of settings.secret.json):")
console.log(`review_familyId=${familyId}`)
console.log(`review_pairingCode=${pairingCode}`)
