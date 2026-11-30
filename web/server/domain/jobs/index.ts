// Scheduled jobs, started by the Cloudflare cron Worker (web/cron) through POST /api/jobs.
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {generateWeeklyAdvice} from "./ai-advice"
import {expirePromo} from "./promo-expiry"

// Every job by name. Its schedule is the `jobs.schedules.<name>` cron expression.
const jobs: Record<string, () => Promise<unknown>> = {
    aiAdvice: () => generateWeeklyAdvice(),
    promoExpiry: expirePromo
}

const running = new Set<string>()

// Normalize whitespace so "0  * * * *" matches "0 * * * *".
const normalizeCron = (cron: string) => cron.trim().split(/\s+/).join(" ")

// Names of the jobs scheduled with a cron expression.
export function jobsForCron(cron: string): string[] {
    const schedules = getSettings().jobs.schedules
    return Object.keys(schedules).filter((name) => schedules[name] && normalizeCron(schedules[name]) === normalizeCron(cron))
}

// Whether a job with this name exists.
export function isJob(name: string): boolean {
    return Object.hasOwn(jobs, name)
}

// Start jobs in the background, skipping unknown jobs and jobs still running. Returns the started names.
export function startJobs(names: string[]): string[] {
    const started = names.filter((name) => isJob(name) && !running.has(name))
    for (const name of started) {
        running.add(name)
        const startedAt = Date.now()
        jobs[name]!()
            .then((result) => logger.info("Jobs.run", name, `Done in ${Date.now() - startedAt}ms`, result))
            .catch((error) => logger.error("Jobs.run", name, error))
            .finally(() => running.delete(name))
    }
    return started
}
