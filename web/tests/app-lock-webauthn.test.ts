// App lock enrollments must survive each other on one device: platform authenticators keep one passkey per
// (RP ID, user handle), so two sessions enrolling with the same handle would leave the first one unable to unlock.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {createHash, generateKeyPairSync, randomBytes, sign, type KeyObject} from "node:crypto"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"
import type {PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON} from "@simplewebauthn/server"
import {isoCBOR} from "@simplewebauthn/server/helpers"
import {createId} from "../server/data/ids"
import {insertSession} from "../server/data/records"
import {closeDatabase} from "../server/data/sql"
import {beginAppLockEnrollment, beginAppLockUnlock, finishAppLockEnrollment, finishAppLockUnlock, type RelyingParty} from "../server/domain/auth/app-lock"
import {resetSettings} from "../server/utils/settings"

;(globalThis as Record<string, unknown>).createError ??= (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-app-lock-"))
const previousAppEnv = process.env.APP_ENV
const rp: RelyingParty = {name: "Saidatela", id: "saidatela.test", origin: "https://saidatela.test"}
const user = {email: "pat@example.com", displayName: "Pat"}

const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url")
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest()
const clientData = (type: string, challenge: string) => Buffer.from(JSON.stringify({type, challenge, origin: rp.origin, crossOrigin: false}))

// A software platform authenticator with the storage rule that causes the bug: a new passkey for the same
// (RP ID, user handle) replaces the previous one.
class PlatformAuthenticator {
    readonly passkeys = new Map<string, {id: Buffer; userHandle: string; privateKey: KeyObject; counter: number}>()

    create(options: PublicKeyCredentialCreationOptionsJSON) {
        const {publicKey, privateKey} = generateKeyPairSync("ec", {namedCurve: "P-256"})
        const jwk = publicKey.export({format: "jwk"})
        const cose = isoCBOR.encode(
            new Map<number, number | Uint8Array>([
                [1, 2],
                [3, -7],
                [-1, 1],
                [-2, Buffer.from(jwk.x!, "base64url")],
                [-3, Buffer.from(jwk.y!, "base64url")]
            ])
        )
        const id = randomBytes(16)
        const counter = Buffer.alloc(4)
        const idLength = Buffer.alloc(2)
        idLength.writeUInt16BE(id.length)
        // Flags: user present, user verified, attested credential data included.
        const authData = Buffer.concat([sha256(options.rp.id!), Buffer.from([0x45]), counter, Buffer.alloc(16), idLength, id, cose])
        const attestationObject = isoCBOR.encode(
            new Map<string, string | Map<never, never> | Uint8Array>([
                ["fmt", "none"],
                ["attStmt", new Map()],
                ["authData", authData]
            ])
        )
        this.passkeys.set(`${options.rp.id}|${options.user.id}`, {id, userHandle: options.user.id, privateKey, counter: 0})
        return {
            id: base64url(id),
            rawId: base64url(id),
            type: "public-key",
            clientExtensionResults: {},
            response: {clientDataJSON: base64url(clientData("webauthn.create", options.challenge)), attestationObject: base64url(attestationObject)}
        }
    }

    get(options: PublicKeyCredentialRequestOptionsJSON) {
        const allowed = new Set(options.allowCredentials?.map((credential) => credential.id))
        const passkey = [...this.passkeys.values()].find((candidate) => allowed.has(base64url(candidate.id)))
        if (!passkey) {
            throw new Error("NotAllowedError: no passkey for this credential")
        }
        passkey.counter += 1
        const counter = Buffer.alloc(4)
        counter.writeUInt32BE(passkey.counter)
        const authenticatorData = Buffer.concat([sha256(options.rpId!), Buffer.from([0x05]), counter])
        const clientDataJSON = clientData("webauthn.get", options.challenge)
        const signature = sign("sha256", Buffer.concat([authenticatorData, sha256(clientDataJSON)]), passkey.privateKey)
        return {
            id: base64url(passkey.id),
            rawId: base64url(passkey.id),
            type: "public-key",
            clientExtensionResults: {},
            response: {clientDataJSON: base64url(clientDataJSON), authenticatorData: base64url(authenticatorData), signature: base64url(signature), userHandle: passkey.userHandle}
        }
    }
}

async function newSession() {
    const now = new Date()
    const id = createId()
    await insertSession({_id: id, userId: "user-1", tokenHash: createId(), createdAt: now, expiresAt: new Date(now.getTime() + 60 * 60_000)})
    return id
}

async function unlock(device: PlatformAuthenticator, sessionId: string) {
    return finishAppLockUnlock(sessionId, device.get(await beginAppLockUnlock(sessionId, rp)), rp)
}

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SDT_database_sqlite_path = path.join(dir, "test.sqlite")
    process.env.SDT_database_d1_accountId = ""
    process.env.SDT_database_d1_databaseId = ""
    process.env.SDT_database_d1_apiToken = ""
    process.env.SDT_security_sessionSecret ??= "app-lock-test-secret"
    resetSettings()
    await closeDatabase()
})

afterAll(async () => {
    await closeDatabase()
    if (previousAppEnv === undefined) {
        delete process.env.APP_ENV
    } else {
        process.env.APP_ENV = previousAppEnv
    }
    resetSettings()
    rmSync(dir, {recursive: true, force: true})
})

describe("app lock enrollment", () => {
    test("gives each enrollment its own random user handle without personal data", async () => {
        const first = await beginAppLockEnrollment(await newSession(), {...user, displayName: undefined}, rp)
        const second = await beginAppLockEnrollment(await newSession(), user, rp)
        const handles = [first.user.id, second.user.id].map((id) => Buffer.from(id, "base64url"))
        expect(handles[0]!.equals(handles[1]!)).toBe(false)
        for (const handle of handles) {
            expect(handle.length).toBe(32)
            expect(handle.toString("utf8")).not.toContain("user-1")
            expect(handle.toString("utf8")).not.toContain(user.email)
        }
        expect(first.user).toMatchObject({name: user.email, displayName: user.email})
        expect(second.user).toMatchObject({name: user.email, displayName: "Pat"})
    })

    test("two sessions enrolled on one device both unlock", async () => {
        const device = new PlatformAuthenticator()
        const sessions = [await newSession(), await newSession()]
        for (const sessionId of sessions) {
            const token = await finishAppLockEnrollment(sessionId, device.create(await beginAppLockEnrollment(sessionId, user, rp)), rp)
            expect(token).toBeString()
        }
        expect(device.passkeys.size).toBe(2)
        for (const sessionId of sessions) {
            expect(await unlock(device, sessionId)).toBeString()
        }
        // Unlocking again uses the advanced signature counter.
        expect(await unlock(device, sessions[0]!)).toBeString()
    })

    test("a reused user handle would replace the first session's passkey", async () => {
        const device = new PlatformAuthenticator()
        const [first, second] = [await newSession(), await newSession()]
        const firstOptions = await beginAppLockEnrollment(first, user, rp)
        await finishAppLockEnrollment(first, device.create(firstOptions), rp)
        const secondOptions = await beginAppLockEnrollment(second, user, rp)
        await finishAppLockEnrollment(second, device.create({...secondOptions, user: {...secondOptions.user, id: firstOptions.user.id}}), rp)
        expect(device.passkeys.size).toBe(1)
        await expect(unlock(device, first)).rejects.toThrow("NotAllowedError")
        expect(await unlock(device, second)).toBeString()
    })

    test("rejects an assertion from another session's passkey", async () => {
        const device = new PlatformAuthenticator()
        const [first, second] = [await newSession(), await newSession()]
        await finishAppLockEnrollment(first, device.create(await beginAppLockEnrollment(first, user, rp)), rp)
        await finishAppLockEnrollment(second, device.create(await beginAppLockEnrollment(second, user, rp)), rp)
        const firstAssertion = device.get(await beginAppLockUnlock(first, rp))
        await beginAppLockUnlock(second, rp)
        await expect(finishAppLockUnlock(second, firstAssertion, rp)).rejects.toThrow()
    })
})
