// Parent consent for support access (privacy critical).
import {describe, expect, test} from "bun:test"
import {supportAccessExpiresAt} from "../server/domain/account/preferences"

describe("supportAccessExpiresAt", () => {
    const now = new Date("2026-01-31T00:00:00Z")
    const ms = 24 * 60 * 60 * 1000

    test("no consent when absent, null or garbage", () => {
        expect(supportAccessExpiresAt(undefined, now)).toBeNull()
        expect(supportAccessExpiresAt({}, now)).toBeNull()
        expect(supportAccessExpiresAt({supportAccessGrantedAt: null}, now)).toBeNull()
        expect(supportAccessExpiresAt({supportAccessGrantedAt: "not a date"}, now)).toBeNull()
        expect(supportAccessExpiresAt({supportAccessGrantedAt: now.toISOString()}, now)).toBeNull()
    })

    test("active until the stored expiry, independent of the current duration setting", () => {
        const grantedAt = new Date(now.getTime() - ms + 1000)
        const expiresAt = new Date(grantedAt.getTime() + ms)
        expect(supportAccessExpiresAt({supportAccessGrantedAt: grantedAt.toISOString(), supportAccessExpiresAt: expiresAt.toISOString()}, now)?.getTime()).toBe(expiresAt.getTime())
    })

    test("lapsed at and after expiry", () => {
        expect(supportAccessExpiresAt({supportAccessGrantedAt: new Date(now.getTime() - ms).toISOString(), supportAccessExpiresAt: now.toISOString()}, now)).toBeNull()
        expect(supportAccessExpiresAt({supportAccessGrantedAt: new Date(now.getTime() - ms - 1000).toISOString(), supportAccessExpiresAt: new Date(now.getTime() - 1000).toISOString()}, now)).toBeNull()
    })
})
