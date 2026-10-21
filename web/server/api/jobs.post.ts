// Start scheduled jobs: by the cron expression that fired on the Cloudflare cron Worker, or by name.
import {z} from "zod"
import {isJob, jobsForCron, startJobs} from "../domain/jobs"
import {hashesMatch} from "../utils/codes"
import {getSettings, requireSetting} from "../utils/settings"

const bodySchema = z.union([z.object({cron: z.string().trim().min(1).max(100)}), z.object({job: z.string().trim().min(1).max(100)})])

export default defineEventHandler(async (event) => {
    const secret = requireSetting(getSettings().jobs.secret, "jobs.secret")
    const header = getHeader(event, "authorization") ?? ""
    if (!header.startsWith("Bearer ") || !hashesMatch(header.slice(7).trim(), secret)) {
        throw createError({statusCode: 401, statusMessage: "Invalid jobs token"})
    }
    const body = await readValidatedBody(event, bodySchema.parse)
    if ("job" in body && !isJob(body.job)) {
        throw createError({statusCode: 404, statusMessage: `Unknown job ${body.job}`})
    }
    // Jobs can outlast the proxy timeout of the caller, so they run in the background.
    setResponseStatus(event, 202)
    return {started: startJobs("job" in body ? [body.job] : jobsForCron(body.cron))}
})
