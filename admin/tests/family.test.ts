// Support access consent of one parent and of a family (privacy critical).
import {describe, expect, test} from "bun:test"
import {getSettings} from "../../web/server/utils/settings"
import type {Doc, UserDocument} from "../../web/shared/types/domain"
import {familySupportAccess} from "../../web/server/domain/account/preferences"
import {userSupportAccess} from "../server/utils/family"

const now = new Date("2026-01-31T00:00:00Z")
const ms = getSettings().admin.supportAccess.days * 24 * 60 * 60 * 1000

function member(id: string, grantedAt?: string): Doc<UserDocument> {
    return {
        _id: id,
        email: `${id}@example.com`,
        familyId: "family",
        providers: [],
        ...(grantedAt ? {preferences: {supportAccessGrantedAt: grantedAt, supportAccessExpiresAt: new Date(Date.parse(grantedAt) + ms).toISOString()}} : {}),
        createdAt: now,
        updatedAt: now
    }
}

describe("userSupportAccess", () => {
    test("null without consent", () => {
        expect(userSupportAccess(member("a"), now)).toBeNull()
    })

    test("null once the consent expired, boundary included", () => {
        expect(userSupportAccess(member("a", new Date(now.getTime() - ms).toISOString()), now)).toBeNull()
        expect(userSupportAccess(member("a", new Date(now.getTime() - ms - 1000).toISOString()), now)).toBeNull()
    })

    test("active consent returns its expiry", () => {
        const grantedAt = new Date(now.getTime() - ms + 1000)
        const access = userSupportAccess(member("a", grantedAt.toISOString()), now)
        expect(access?.grantedByUserId).toBe("a")
        expect(access?.expiresAt).toBe(new Date(grantedAt.getTime() + ms).toISOString())
    })
})

describe("familySupportAccess", () => {
    test("null when no parent consents", () => {
        expect(familySupportAccess([member("a"), member("b")], now)).toBeNull()
    })

    test("of several consents the one that lasts the longest wins", () => {
        const shorter = member("a", new Date(now.getTime() - ms + 1000).toISOString())
        const longer = member("b", now.toISOString())
        expect(familySupportAccess([shorter, longer], now)?.grantedByUserId).toBe("b")
        expect(familySupportAccess([longer, shorter], now)?.grantedByUserId).toBe("b")
    })

    test("an expired consent does not count even when another parent has none", () => {
        const expired = member("a", new Date(now.getTime() - ms - 1000).toISOString())
        expect(familySupportAccess([expired, member("b")], now)).toBeNull()
    })
})
