// In-memory rate limiting: window behavior and the documented 429 + Retry-After contract.
import {beforeEach, describe, expect, test} from "bun:test"

// enforceRateLimit uses the h3 utilities Nitro auto-imports at runtime; stub them for the tests.
const responseHeaders: Record<string, unknown> = {}
;(globalThis as Record<string, unknown>).getRequestIP = (event: {ip?: string; forwardedFor?: string}, options?: {xForwardedFor?: boolean}) => (options?.xForwardedFor ? (event?.forwardedFor ?? event?.ip) : event?.ip) ?? "unknown"
;(globalThis as Record<string, unknown>).setResponseHeader = (_event: unknown, name: string, value: unknown) => {
    responseHeaders[name.toLowerCase()] = value
}
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

process.env.SAIDATELA_rateLimit_enabled = "true"

const {consumeRateLimit, enforceRateLimit, resetRateLimits} = await import("../server/utils/rate-limit")
const {parseSettings} = await import("../server/utils/settings")
const {readFileSync} = await import("node:fs")
const path = (await import("node:path")).default

function loadJson(file: string): Record<string, unknown> {
    const raw = readFileSync(path.join(import.meta.dir, "..", file), "utf8").replace(/^\s*\/\/.*$/gm, "")
    return JSON.parse(raw)
}

beforeEach(() => {
    resetRateLimits()
    for (const key of Object.keys(responseHeaders)) {
        delete responseHeaders[key]
    }
})

describe("consumeRateLimit", () => {
    test("allows up to the limit and reports the remaining quota", () => {
        const bucket = {maxAttempts: 3, windowSeconds: 60}
        const now = 1_000_000
        expect(consumeRateLimit(bucket, ["k"], now)).toMatchObject({allowed: true, remaining: 2})
        expect(consumeRateLimit(bucket, ["k"], now)).toMatchObject({allowed: true, remaining: 1})
        expect(consumeRateLimit(bucket, ["k"], now)).toMatchObject({allowed: true, remaining: 0})
        const denied = consumeRateLimit(bucket, ["k"], now)
        expect(denied.allowed).toBe(false)
        expect(denied.remaining).toBe(0)
    })

    test("denial reports a Retry-After within the window", () => {
        const bucket = {maxAttempts: 1, windowSeconds: 60}
        const now = 1_000_000
        consumeRateLimit(bucket, ["k"], now)
        const denied = consumeRateLimit(bucket, ["k"], now + 5_000)
        expect(denied.allowed).toBe(false)
        expect(denied.retryAfterSeconds).toBeGreaterThan(0)
        expect(denied.retryAfterSeconds).toBeLessThanOrEqual(60)
    })

    test("the window resets after windowSeconds", () => {
        const bucket = {maxAttempts: 1, windowSeconds: 60}
        const now = 1_000_000
        expect(consumeRateLimit(bucket, ["k"], now).allowed).toBe(true)
        expect(consumeRateLimit(bucket, ["k"], now).allowed).toBe(false)
        expect(consumeRateLimit(bucket, ["k"], now + 60_001).allowed).toBe(true)
    })

    test("keys are independent from each other", () => {
        const bucket = {maxAttempts: 1, windowSeconds: 60}
        const now = 1_000_000
        expect(consumeRateLimit(bucket, ["ip:a"], now).allowed).toBe(true)
        expect(consumeRateLimit(bucket, ["ip:a"], now).allowed).toBe(false)
        expect(consumeRateLimit(bucket, ["ip:b"], now).allowed).toBe(true)
    })

    test("a throttled key does not burn the quota of the other keys", () => {
        const bucket = {maxAttempts: 2, windowSeconds: 60}
        const now = 1_000_000
        consumeRateLimit(bucket, ["ip:a", "email:x"], now)
        consumeRateLimit(bucket, ["ip:b", "email:x"], now)
        // The email target is exhausted: the calls are denied and the fresh ip key must not move.
        for (let i = 0; i < 5; i++) {
            expect(consumeRateLimit(bucket, ["ip:c", "email:x"], now).allowed).toBe(false)
        }
        // The untouched key still has its full quota, proving the denials consumed nothing.
        expect(consumeRateLimit(bucket, ["ip:c", "email:y"], now).allowed).toBe(true)
        expect(consumeRateLimit(bucket, ["ip:c", "email:y"], now).allowed).toBe(true)
        expect(consumeRateLimit(bucket, ["ip:c", "email:y"], now).allowed).toBe(false)
    })

    test("keeps live quotas when the map is full instead of evicting them", () => {
        const bucket = {maxAttempts: 1, windowSeconds: 3600}
        const now = 1_000_000
        for (let i = 0; i < 10_000; i++) {
            expect(consumeRateLimit(bucket, [`burst:${i}`], now).allowed).toBe(true)
        }
        // New keys are refused while every stored window is still live.
        expect(consumeRateLimit(bucket, ["burst:overflow"], now).allowed).toBe(false)
        // The first key was not evicted, so its exhausted quota still holds.
        expect(consumeRateLimit(bucket, ["burst:0"], now).allowed).toBe(false)
        // Once those windows expire, the map accepts keys again.
        expect(consumeRateLimit(bucket, ["burst:later"], now + 3600 * 1000).allowed).toBe(true)
    })
})

describe("enforceRateLimit", () => {
    test("throws 429 with a Retry-After header once the bucket is exhausted", () => {
        const bucket = {maxAttempts: 2, windowSeconds: 300}
        const event = {ip: "203.0.113.5"} as never
        enforceRateLimit(event, bucket, "test", ["code:ABC"])
        enforceRateLimit(event, bucket, "test", ["code:ABC"])
        let error: {statusCode?: number} | undefined
        try {
            enforceRateLimit(event, bucket, "test", ["code:ABC"])
        } catch (thrown) {
            error = thrown as {statusCode?: number}
        }
        expect(error?.statusCode).toBe(429)
        expect(responseHeaders["retry-after"]).toBeGreaterThan(0)
        expect(responseHeaders["retry-after"]).toBeLessThanOrEqual(300)
    })

    test("throttles per target as well as per IP", () => {
        const bucket = {maxAttempts: 2, windowSeconds: 60}
        enforceRateLimit({ip: "203.0.113.5"} as never, bucket, "test", ["email:kid@example.com"])
        enforceRateLimit({ip: "203.0.113.6"} as never, bucket, "test", ["email:kid@example.com"])
        // The target is exhausted: another IP trying the same target is still denied.
        let denied = false
        try {
            enforceRateLimit({ip: "203.0.113.7"} as never, bucket, "test", ["email:kid@example.com"])
        } catch {
            denied = true
        }
        expect(denied).toBe(true)
        // That IP was not burned by the denial: another target still goes through.
        enforceRateLimit({ip: "203.0.113.7"} as never, bucket, "test", ["email:other@example.com"])
    })

    test("ignores X-Forwarded-For unless a trusted proxy is configured", () => {
        const bucket = {maxAttempts: 1, windowSeconds: 60}
        enforceRateLimit({ip: "10.0.0.1", forwardedFor: "203.0.113.9"} as never, bucket, "test")
        // Same spoofed header but a different connection is a different caller by default.
        enforceRateLimit({ip: "10.0.0.2", forwardedFor: "203.0.113.9"} as never, bucket, "test")
        // Same connection reuses its bucket regardless of the header it sends.
        let denied = false
        try {
            enforceRateLimit({ip: "10.0.0.1", forwardedFor: "203.0.113.10"} as never, bucket, "test")
        } catch {
            denied = true
        }
        expect(denied).toBe(true)
    })
})

describe("settings", () => {
    test("the default settings file defines every rate limit bucket", () => {
        const settings = parseSettings(loadJson("settings.json"))
        expect(settings.rateLimit.enabled).toBe(true)
        expect(settings.rateLimit.trustProxy).toBe(false)
        for (const bucket of [settings.rateLimit.devicePair, settings.rateLimit.deviceDeactivate, settings.rateLimit.magicLink, settings.rateLimit.codeIssue, settings.rateLimit.timeRequest]) {
            expect(bucket.maxAttempts).toBeGreaterThan(0)
            expect(bucket.windowSeconds).toBeGreaterThan(0)
        }
    })
})
