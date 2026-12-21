// Update the signed-in parent's account preferences.
import {z} from "zod"
import {locales} from "~~/shared/i18n"
import {defaultMeasurementSystem, measurementSystems} from "~~/shared/measurement"
import {defaultNotificationLevel, notificationLevels} from "~~/shared/types/domain"
import {listUsersByFamily} from "../../data/records"
import {familySupportAccess, setPreferences, setSupportAccess} from "../../domain/account/preferences"
import {requireAuth} from "../../domain/auth/session"
import logger from "../../utils/logger"

const bodySchema = z.object({
    locale: z.enum(locales).optional(),
    measurementSystem: z.enum(measurementSystems).optional(),
    notificationLevel: z.enum(notificationLevels).optional(),
    supportAccess: z.object({familyId: z.string(), days: z.number().int().positive().nullable()}).optional()
})

export default defineEventHandler(async (event) => {
    const auth = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const {supportAccess, ...preferences} = body
    const user = Object.keys(preferences).length ? await setPreferences(auth.user, preferences) : auth.user
    const result = {locale: user.preferences?.locale, measurementSystem: user.preferences?.measurementSystem ?? defaultMeasurementSystem, notificationLevel: user.preferences?.notificationLevel ?? defaultNotificationLevel}
    if (supportAccess !== undefined) {
        await setSupportAccess(user, supportAccess.familyId, supportAccess.days)
        logger.info("Account.supportAccess", `User ${auth.user._id}`, supportAccess.days === null ? "Revoked support access" : "Granted support access")
        const access = familySupportAccess(await listUsersByFamily(auth.family._id))
        return {...result, supportAccess: access ? {grantedAt: access.grantedAt, expiresAt: access.expiresAt} : null}
    }
    return result
})
