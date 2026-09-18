// Plain and HTML bodies for the transactional emails sent by Saidatela.
import {getSettings} from "../../utils/settings"

// Wrap a message in the shared HTML layout.
function layout(title: string, body: string, actionUrl: string, actionLabel: string): string {
    const appName = getSettings().app.name
    return `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#f4f6fb;padding:32px;color:#1c2333">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:14px;padding:32px;box-shadow:0 4px 24px rgba(20,30,60,.08)">
<p style="margin:0 0 12px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#5b6b8c">${appName}</p>
<h1 style="margin:0 0 16px;font-size:22px">${title}</h1>
<p style="margin:0 0 24px;line-height:1.6">${body}</p>
<a href="${actionUrl}" style="display:inline-block;background:#2f5bea;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">${actionLabel}</a>
<p style="margin:24px 0 0;font-size:12px;color:#7a869c;word-break:break-all">If the button does not work, open this link: ${actionUrl}</p>
</div></body></html>`
}

// Email with the one time login link.
export function magicLinkEmail(link: string, minutes: number): {subject: string; text: string; html: string} {
    const appName = getSettings().app.name
    return {
        subject: `Sign in to ${appName}`,
        text: `Use this link to sign in to ${appName}: ${link}\n\nThe link expires in ${minutes} minutes. If you did not request it, you can ignore this email.`,
        html: layout("Sign in", `Use the button below to sign in. The link expires in ${minutes} minutes. If you did not request it, you can ignore this email.`, link, `Sign in to ${appName}`)
    }
}

// Email inviting another parent to join the family.
export function inviteEmail(link: string, inviterName: string, familyName: string): {subject: string; text: string; html: string} {
    const appName = getSettings().app.name
    return {
        subject: `${inviterName} invited you to ${familyName} on ${appName}`,
        text: `${inviterName} invited you to manage ${familyName} on ${appName}. Accept the invitation here: ${link}`,
        html: layout("You have been invited", `${inviterName} invited you to help manage <strong>${familyName}</strong> on ${appName}. Sign in with the email address this invitation was sent to.`, link, "Accept invitation")
    }
}

// Email sent to every parent when a child runs out of time and asks for more.
// The message carries two one-click links so a parent can approve or deny without signing in first.
export function timeRequestEmail(childName: string, deviceName: string, minutes: number, approveUrl: string, denyUrl: string, expiryMinutes: number): {subject: string; text: string; html: string} {
    const appName = getSettings().app.name
    const body = `${childName} ran out of screen time${deviceName ? ` on ${deviceName}` : ""} and asks for ${minutes} more minutes. Use one of the buttons below: the request can only be decided once.`
    return {
        subject: `${childName} asks for ${minutes} more minutes on ${appName}`,
        text: `${body}\n\nApprove (${minutes} min): ${approveUrl}\nDeny: ${denyUrl}\n\nThe links expire in ${expiryMinutes} minutes.`,
        html: `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#f4f6fb;padding:32px;color:#1c2333">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:14px;padding:32px;box-shadow:0 4px 24px rgba(20,30,60,.08)">
<p style="margin:0 0 12px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#5b6b8c">${appName}</p>
<h1 style="margin:0 0 16px;font-size:22px">${childName} asks for ${minutes} more minutes</h1>
<p style="margin:0 0 24px;line-height:1.6">${body} The links expire in ${expiryMinutes} minutes.</p>
<p style="margin:0 0 12px"><a href="${approveUrl}" style="display:inline-block;background:#16a394;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">Approve ${minutes} min</a></p>
<p style="margin:0"><a href="${denyUrl}" style="display:inline-block;background:#fff;color:#ef5f5f;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;border:1px solid #ef5f5f">Deny request</a></p>
<p style="margin:24px 0 0;font-size:12px;color:#7a869c;word-break:break-all">Approve: ${approveUrl}<br/>Deny: ${denyUrl}</p>
</div></body></html>`
    }
}

// Redirect target after a one-click email decision, so the dashboard can show what happened.
// `already:` keeps who decided first visible when the second parent clicks later.
export type TimeRequestRedirect = "approved" | "denied" | "already-approved" | "already-denied" | "expired" | "invalid"

// Human readable banner for a time-request redirect query value.
export function timeRequestAlert(value: string | null | undefined): {tone: "success" | "info" | "error"; message: string} | null {
    switch (value) {
        case "approved":
            return {tone: "success", message: "Extra time approved and sent to the child's devices."}
        case "denied":
            return {tone: "info", message: "The extra-time request was denied."}
        case "already-approved":
            return {tone: "info", message: "This request was already approved by the other parent."}
        case "already-denied":
            return {tone: "info", message: "This request was already denied by the other parent."}
        case "expired":
            return {tone: "error", message: "This extra-time request has expired."}
        case "invalid":
            return {tone: "error", message: "This extra-time link is invalid."}
        default:
            return null
    }
}
