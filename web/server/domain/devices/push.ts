// Send Firebase Cloud Messaging (HTTP v1) data messages to child devices.
// The service account JSON is used to mint short lived OAuth2 access tokens without extra dependencies.
import {createSign} from "node:crypto"
import {readFileSync} from "node:fs"
import type {DeviceDocument} from "~~/shared/types/domain"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"

interface ServiceAccount {
    client_email: string
    private_key: string
    project_id?: string
}

let cachedAccount: ServiceAccount | null | undefined
let cachedToken: {value: string; expiresAt: number} | undefined

// Load the service account from an inline JSON string or a file path.
function serviceAccount(): ServiceAccount | null {
    if (cachedAccount !== undefined) {
        return cachedAccount
    }
    const raw = getSettings().firebase.serviceAccount
    if (!raw) {
        cachedAccount = null
        return null
    }
    try {
        const json = raw.trim().startsWith("{") ? raw : readFileSync(raw, "utf8")
        cachedAccount = JSON.parse(json) as ServiceAccount
    } catch (error) {
        logger.error("Push.serviceAccount", "Could not load the Firebase service account", error)
        cachedAccount = null
    }
    return cachedAccount
}

// Whether push delivery is configured.
export function isPushConfigured(): boolean {
    return Boolean(serviceAccount())
}

// Base64url encode JSON for the JWT.
function encode(value: unknown): string {
    return Buffer.from(JSON.stringify(value)).toString("base64url")
}

// Obtain (and cache) an OAuth2 access token for the FCM scope using a signed JWT.
async function accessToken(): Promise<string> {
    if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
        return cachedToken.value
    }
    const account = serviceAccount()!
    const now = Math.floor(Date.now() / 1000)
    const unsigned = `${encode({alg: "RS256", typ: "JWT"})}.${encode({iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600})}`
    const signature = createSign("RSA-SHA256").update(unsigned).sign(account.private_key, "base64url")
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: {"Content-Type": "application/x-www-form-urlencoded"},
        body: new URLSearchParams({grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}`})
    })
    if (!response.ok) {
        throw new Error(`Google OAuth token request failed with status ${response.status}`)
    }
    const token = (await response.json()) as {access_token: string; expires_in: number}
    cachedToken = {value: token.access_token, expiresAt: Date.now() + token.expires_in * 1000}
    return token.access_token
}

// Send a data-only push to a device. Failures are logged and never propagate: the device polls anyway.
export async function pushToDevice(device: Pick<DeviceDocument, "_id" | "pushToken" | "platform">, data: Record<string, string>): Promise<boolean> {
    const account = serviceAccount()
    const projectId = getSettings().firebase.projectId || account?.project_id
    if (!account || !projectId || !device.pushToken) {
        return false
    }
    try {
        const message = {
            message: {
                token: device.pushToken,
                data,
                android: {priority: "high"},
                apns: {headers: {"apns-priority": "10", "apns-push-type": "background"}, payload: {aps: {"content-available": 1}}}
            }
        }
        const response = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
            method: "POST",
            headers: {Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json"},
            body: JSON.stringify(message)
        })
        if (!response.ok) {
            logger.warn("Push.send", `Device ${device._id?.toHexString()}`, `FCM returned status ${response.status}`, await response.text())
            return false
        }
        logger.info("Push.send", `Device ${device._id?.toHexString()}`, data.type)
        return true
    } catch (error) {
        logger.error("Push.send", `Device ${device._id?.toHexString()}`, error)
        return false
    }
}
