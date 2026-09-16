// Plain and HTML bodies for the transactional emails sent by Chapperone.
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
