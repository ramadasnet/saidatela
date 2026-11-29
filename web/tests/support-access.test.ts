// Parent consent for support access (privacy critical).
import {describe, expect, test} from "bun:test"
import {supportAccessExpiresAt} from "../server/domain/account/preferences"
import {getSettings} from "../server/utils/settings"

describe("supportAccessExpiresAt", () => {
    const now = new Date("2026-01-31T00:00:00Z")
    const ms = getSettings().admin.supportAccessDays * 24 * 60 * 60 * 1000

    test("no consent when absent, null or garbage", () => {
        expect(supportAccessExpiresAt(undefined, now)).toBeNull()
        expect(supportAccessExpiresAt({}, now)).toBeNull()
        expect(supportAccessExpiresAt({supportAccessGrantedAt: null}, now)).toBeNull()
        expect(supportAccessExpiresAt({supportAccessGrantedAt: "not a date"}, now)).toBeNull()
    })

    test("active until the configured days pass", () => {
        const grantedAt = new Date(now.getTime() - ms + 1000)
        expect(supportAccessExpiresAt({supportAccessGrantedAt: grantedAt.toISOString()}, now)?.getTime()).toBe(grantedAt.getTime() + ms)
    })

    test("lapsed at and after expiry", () => {
        expect(supportAccessExpiresAt({supportAccessGrantedAt: new Date(now.getTime() - ms).toISOString()}, now)).toBeNull()
        expect(supportAccessExpiresAt({supportAccessGrantedAt: new Date(now.getTime() - ms - 1000).toISOString()}, now)).toBeNull()
    })
})
