// Small in-memory rate limiter for abuse-prone endpoints (pairing, deactivation codes, magic links,
// extra time requests). Counters are per process, which is fine for the single instance deployments
// this app targets, and every threshold comes from the `rateLimit` settings block so environments can
// tune limits without code changes. Exceeding a bucket answers 429 with a Retry-After header.
import type {H3Event} from "h3"
import logger from "./logger"
import {getSettings} from "./settings"
import {localizedError} from "./i18n"

// A rate limit bucket: at most `maxAttempts` requests per key within a fixed `windowSeconds` window.
export interface RateLimitBucket {
    maxAttempts: number
    windowSeconds: number
}

// Outcome of a consumption attempt.
export interface RateLimitResult {
    allowed: boolean
    remaining: number
    retryAfterSeconds: number
}

// One fixed window per key: requests counted and when the window resets.
interface RateLimitWindow {
    count: number
    resetAt: number
}

const windows = new Map<string, RateLimitWindow>()
// Bound memory usage: expired entries are dropped once the map grows past this many keys.
const maxWindows = 10_000

// Consume one attempt for every key. All keys share the outcome: when any of them is over the limit
// nothing is counted, so a throttled caller cannot burn the quota of its other keys. Keys must be
// fully qualified (bucket name included) to keep buckets independent.
export function consumeRateLimit(bucket: RateLimitBucket, keys: string[], now = Date.now()): RateLimitResult {
    const active: RateLimitWindow[] = []
    for (const key of keys) {
        let window = windows.get(key)
        if (!window || window.resetAt <= now) {
            // Replacing an expired key does not grow the map. A brand new key is refused while the
            // cap is still full of live windows, so those quotas keep running.
            if (!window && windows.size >= maxWindows) {
                pruneExpiredWindows(now)
                if (windows.size >= maxWindows) {
                    return {allowed: false, remaining: 0, retryAfterSeconds: bucket.windowSeconds}
                }
            }
            window = {count: 0, resetAt: now + bucket.windowSeconds * 1000}
            windows.set(key, window)
        }
        if (window.count >= bucket.maxAttempts) {
            return {allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((window.resetAt - now) / 1000))}
        }
        active.push(window)
    }
    for (const window of active) {
        window.count += 1
    }
    return {allowed: true, remaining: bucket.maxAttempts - active[0]!.count, retryAfterSeconds: 0}
}

// Drop expired windows. Live windows are never evicted: dropping one would hand that IP, email or
// code a fresh quota before its window ended. Callers refuse new keys once the map is full instead.
function pruneExpiredWindows(now: number): void {
    for (const [key, window] of windows) {
        if (window.resetAt <= now) {
            windows.delete(key)
        }
    }
}

// Forget all windows (tests only).
export function resetRateLimits(): void {
    windows.clear()
}

// Enforce a settings-configured bucket on a request. `keys` are the extra throttle targets on top of
// the caller IP, for example a pairing code or an email address. Throws 429 with Retry-After when
// the bucket is exhausted.
export function enforceRateLimit(event: H3Event, bucket: RateLimitBucket, scope: string, keys: string[] = []): void {
    const settings = getSettings()
    if (!settings.rateLimit.enabled) {
        return
    }
    const ip = (settings.rateLimit.trustProxy ? getRequestIP(event, {xForwardedFor: true}) : getRequestIP(event)) || "unknown"
    const result = consumeRateLimit(bucket, [`${scope}:ip:${ip}`, ...keys.map((key) => `${scope}:${key}`)])
    if (!result.allowed) {
        setResponseHeader(event, "Retry-After", result.retryAfterSeconds)
        logger.warn("RateLimit", scope, ip, `Too many requests, retry in ${result.retryAfterSeconds}s`)
        throw localizedError(429, "server.errors.tooManyRequests")
    }
}
