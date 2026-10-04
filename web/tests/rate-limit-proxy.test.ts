// Rate limiting behind a trusted proxy: X-Forwarded-For selects the IP bucket.
// Runs in its own file because settings are cached per process and the proxy flag is on here.
import {afterAll, beforeEach, describe, expect, test} from "bun:test"

// enforceRateLimit uses the h3 utilities Nitro auto-imports at runtime; stub them for the tests.
;(globalThis as Record<string, unknown>).getRequestIP = (event: {ip?: string; forwardedFor?: string}, options?: {xForwardedFor?: boolean}) => (options?.xForwardedFor ? (event?.forwardedFor ?? event?.ip) : event?.ip) ?? "unknown"
;(globalThis as Record<string, unknown>).setResponseHeader = () => {}
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

process.env.SAIDATELA_rateLimit_enabled = "true"
process.env.SAIDATELA_rateLimit_trustProxy = "true"

const {enforceRateLimit, resetRateLimits} = await import("../server/utils/rate-limit")
const {resetSettings} = await import("../server/utils/settings")

beforeEach(() => {
    // Reload settings (picks up the proxy flag above) on a clean limiter.
    resetSettings()
    resetRateLimits()
})

const originalRateLimitEnabled = process.env.SAIDATELA_rateLimit_enabled

afterAll(() => {
    // Do not leak this file's settings into other test files sharing this process.
    delete process.env.SAIDATELA_rateLimit_trustProxy
    if (originalRateLimitEnabled === undefined) {
        delete process.env.SAIDATELA_rateLimit_enabled
    } else {
        process.env.SAIDATELA_rateLimit_enabled = originalRateLimitEnabled
    }
    resetSettings()
    resetRateLimits()
})

describe("enforceRateLimit behind a trusted proxy", () => {
    test("keys buckets by X-Forwarded-For when trustProxy is enabled", () => {
        const bucket = {maxAttempts: 1, windowSeconds: 60}
        enforceRateLimit({ip: "10.0.0.1", forwardedFor: "203.0.113.9"} as never, bucket, "test")
        // A different connection presenting the same forwarded address shares its bucket.
        let denied = false
        try {
            enforceRateLimit({ip: "10.0.0.2", forwardedFor: "203.0.113.9"} as never, bucket, "test")
        } catch {
            denied = true
        }
        expect(denied).toBe(true)
    })
})
