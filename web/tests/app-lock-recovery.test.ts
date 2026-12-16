// Leaving the app lock for email sign in must not let a provider session that is still signed in on the device
// get back in: the browser is limited to an email link until it signs in again.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import type {H3Event} from "h3"
import {resetSettings} from "../server/utils/settings"

interface CookieEvent {
    cookies: Map<string, {value: string; options?: Record<string, unknown>}>
}
const globals = globalThis as Record<string, unknown>
globals.getCookie = (event: CookieEvent, name: string) => event.cookies.get(name)?.value
globals.setCookie = (event: CookieEvent, name: string, value: string, options?: Record<string, unknown>) => event.cookies.set(name, {value, options})
globals.deleteCookie = (event: CookieEvent, name: string) => event.cookies.delete(name)

const {appLockRecoveryCookie, hasAppLockRecovery, startAppLockRecovery} = await import("../server/domain/auth/session")
const previousPassword = process.env.SDT_mail_password
const browser = () => ({cookies: new Map()}) as CookieEvent & H3Event

beforeAll(() => {
    process.env.SDT_mail_password = "smtp-token"
    resetSettings()
})

afterAll(() => {
    if (previousPassword === undefined) {
        delete process.env.SDT_mail_password
    } else {
        process.env.SDT_mail_password = previousPassword
    }
    resetSettings()
})

describe("app lock recovery", () => {
    test("marks the browser with an httpOnly cookie that limits sign in to email", () => {
        const event = browser()
        expect(hasAppLockRecovery(event)).toBe(false)
        startAppLockRecovery(event)
        expect(event.cookies.get(appLockRecoveryCookie)?.options).toMatchObject({httpOnly: true, sameSite: "lax", path: "/"})
        expect(hasAppLockRecovery(event)).toBe(true)
    })

    test("never locks a browser out when email sign in is not configured", () => {
        const event = browser()
        startAppLockRecovery(event)
        delete process.env.SDT_mail_password
        process.env.SDT_mail_user = "smtp-user"
        resetSettings()
        try {
            expect(hasAppLockRecovery(event)).toBe(false)
        } finally {
            delete process.env.SDT_mail_user
            process.env.SDT_mail_password = "smtp-token"
            resetSettings()
        }
    })
})
