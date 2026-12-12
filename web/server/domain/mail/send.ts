// Deliver email when SMTP is configured.
import nodemailer from "nodemailer"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"

export interface OutboundEmail {
    to: string
    sender: "default" | "noreply"
    subject: string
    text: string
    html: string
}

// Check whether outbound SMTP delivery is available (a server with a user also needs its password).
export function isMailConfigured(): boolean {
    const mail = getSettings().mail
    return Boolean(mail.host && (mail.password || !mail.user))
}

// Send an email and report whether delivery was attempted.
export async function sendMail(message: OutboundEmail): Promise<boolean> {
    const mail = getSettings().mail
    if (!isMailConfigured()) {
        logger.warn("Mail.send", `To ${message.to}`, "SMTP is not configured; message was not delivered")
        return false
    }
    const transporter = nodemailer.createTransport({
        host: mail.host,
        port: mail.port,
        secure: mail.secure || mail.port === 465,
        auth: mail.user && mail.password ? {user: mail.user, pass: mail.password} : undefined
    })
    const from = message.sender === "noreply" ? mail.noreplyFrom.trim() || mail.from : mail.from
    await transporter.sendMail({from, to: message.to, subject: message.subject, text: message.text, html: message.html})
    logger.info("Mail.send", `To ${message.to}`, message.subject)
    return true
}
