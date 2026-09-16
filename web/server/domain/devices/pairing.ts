// Pairing codes and QR codes that link a child app installation to a device record.
import QRCode from "qrcode"
import type {ObjectId} from "mongodb"
import type {DeviceDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {generateShortCode, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"

export interface PairingInfo {
    code: string
    qr: string
    expiresAt: string
}

// Payload embedded in the QR: the code plus the API origin the app should use.
export function pairingPayload(code: string): string {
    return `chapperone://pair?code=${code}&api=${encodeURIComponent(getSettings().app.url)}`
}

// Render the pairing QR as an SVG data URL.
export async function pairingQr(code: string): Promise<string> {
    const svg = await QRCode.toString(pairingPayload(code), {type: "svg", margin: 1, width: 240, color: {dark: "#1c2333", light: "#ffffff"}})
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`
}

// Issue (or re-issue) a pairing code for a device that has not been paired yet.
export async function issuePairingCode(deviceId: ObjectId): Promise<PairingInfo> {
    const settings = getSettings().devices
    const code = generateShortCode()
    const expiresAt = new Date(Date.now() + settings.pairingCodeMinutes * 60 * 1000)
    const db = await collections()
    await db.devices.updateOne({_id: deviceId}, {$set: {pairingCodeHash: hashSecret(code), pairingCodeExpiresAt: expiresAt, updatedAt: new Date()}})
    logger.info("Pairing.issue", `Device ${deviceId.toHexString()}`, `Expires ${expiresAt.toISOString()}`)
    return {code, qr: await pairingQr(code), expiresAt: expiresAt.toISOString()}
}

// Find the pending device that matches a pairing code.
export async function findDeviceByPairingCode(code: string): Promise<(DeviceDocument & {_id: ObjectId}) | null> {
    const db = await collections()
    return db.devices.findOne({pairingCodeHash: hashSecret(code), status: "pending", pairingCodeExpiresAt: {$gt: new Date()}}) as Promise<(DeviceDocument & {_id: ObjectId}) | null>
}
