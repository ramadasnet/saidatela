// Cloudflare cron Worker: each cron trigger asks the app to run the jobs scheduled with that expression
// (`jobs.schedules` setting). Deploy with `make cron-deploy`, which sets APP_URL, JOBS_SECRET and the triggers.

interface Env {
    APP_URL: string
    JOBS_SECRET: string
}

export default {
    async scheduled(controller: {cron: string}, env: Env): Promise<void> {
        const response = await fetch(new URL("/api/jobs", env.APP_URL), {
            method: "POST",
            headers: {authorization: `Bearer ${env.JOBS_SECRET}`, "content-type": "application/json"},
            body: JSON.stringify({cron: controller.cron})
        })
        const result = await response.text()
        // Throwing marks the run as failed in the Cloudflare dashboard.
        if (!response.ok) {
            throw new Error(`Jobs for "${controller.cron}" failed with ${response.status}: ${result}`)
        }
        console.log(`Jobs for "${controller.cron}": ${result}`)
    }
}
