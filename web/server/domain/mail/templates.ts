// Plain and HTML bodies for the transactional emails sent by Saidatela.
import {defaultLocale, type Locale, type MessageKey, type MessageParams} from "~~/shared/i18n"
import {tr} from "../../utils/i18n"
import {getSettings} from "../../utils/settings"

type Email = {subject: string; text: string; html: string}

// Escape text inserted into the HTML bodies.
function escapeHtml(value: string | number): string {
    return String(value).replace(/[&<>"']/g, (char) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char] ?? char)
}

// Escape every parameter for an HTML body.
function escapeParams(params: MessageParams): MessageParams {
    return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, typeof value === "number" ? value : escapeHtml(value)]))
}

// Wrap a message in the shared HTML layout.
function layout(locale: Locale, title: string, body: string, actionUrl: string, actionLabel: string): string {
    const appName = escapeHtml(getSettings().app.name)
    return `<!doctype html><html lang="${locale}"><body style="font-family:Helvetica,Arial,sans-serif;background:#f4f6fb;padding:32px;color:#1c2333">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:14px;padding:32px;box-shadow:0 4px 24px rgba(20,30,60,.08)">
<p style="margin:0 0 12px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#5b6b8c">${appName}</p>
<h1 style="margin:0 0 16px;font-size:22px">${title}</h1>
<p style="margin:0 0 24px;line-height:1.6">${body}</p>
<a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#2f5bea;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">${actionLabel}</a>
<p style="margin:24px 0 0;font-size:12px;color:#7a869c;word-break:break-all">${tr("server.mail.linkFallback", {url: escapeHtml(actionUrl)}, locale)}</p>
</div></body></html>`
}

// Email with the one time login link.
export function magicLinkEmail(link: string, minutes: number, locale: Locale = defaultLocale): Email {
    const params = {app: getSettings().app.name, link, minutes}
    const html = escapeParams(params)
    return {
        subject: tr("server.mail.magicLink.subject", params, locale),
        text: tr("server.mail.magicLink.text", params, locale),
        html: layout(locale, tr("server.mail.magicLink.title", html, locale), tr("server.mail.magicLink.body", html, locale), link, tr("server.mail.magicLink.action", html, locale))
    }
}

// Email inviting another parent to join the family.
export function inviteEmail(link: string, inviterName: string, familyName: string, locale: Locale = defaultLocale): Email {
    const params = {app: getSettings().app.name, link, inviter: inviterName, family: familyName}
    const html = {...escapeParams(params), family: `<strong>${escapeHtml(familyName)}</strong>`}
    return {
        subject: tr("server.mail.invite.subject", params, locale),
        text: tr("server.mail.invite.text", params, locale),
        html: layout(locale, tr("server.mail.invite.title", html, locale), tr("server.mail.invite.body", html, locale), link, tr("server.mail.invite.action", html, locale))
    }
}

// Email sent to every parent when a child runs out of time and asks for more.
// The message carries two one-click links so a parent can approve or deny without signing in first.
export function timeRequestEmail(childName: string, deviceName: string, minutes: number, approveUrl: string, denyUrl: string, expiryMinutes: number, locale: Locale = defaultLocale): Email {
    const appName = getSettings().app.name
    const params = {app: appName, child: childName, device: deviceName, minutes, expiry: expiryMinutes}
    const html = escapeParams(params)
    const bodyKey = deviceName ? "server.mail.timeRequest.bodyOnDevice" : "server.mail.timeRequest.body"
    const t = (key: MessageKey, values: MessageParams = params) => tr(key, values, locale)
    return {
        subject: t("server.mail.timeRequest.subject"),
        text: `${t(bodyKey)}\n\n${t("server.mail.timeRequest.approveLink", {minutes, url: approveUrl})}\n${t("server.mail.timeRequest.denyLink", {url: denyUrl})}\n\n${t("server.mail.timeRequest.expires")}`,
        html: `<!doctype html><html lang="${locale}"><body style="font-family:Helvetica,Arial,sans-serif;background:#f4f6fb;padding:32px;color:#1c2333">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:14px;padding:32px;box-shadow:0 4px 24px rgba(20,30,60,.08)">
<p style="margin:0 0 12px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#5b6b8c">${escapeHtml(appName)}</p>
<h1 style="margin:0 0 16px;font-size:22px">${t("server.mail.timeRequest.title", html)}</h1>
<p style="margin:0 0 24px;line-height:1.6">${t(bodyKey, html)} ${t("server.mail.timeRequest.expires", html)}</p>
<p style="margin:0 0 12px"><a href="${escapeHtml(approveUrl)}" style="display:inline-block;background:#16a394;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">${t("server.mail.timeRequest.approve", html)}</a></p>
<p style="margin:0"><a href="${escapeHtml(denyUrl)}" style="display:inline-block;background:#fff;color:#ef5f5f;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;border:1px solid #ef5f5f">${t("server.mail.timeRequest.deny", html)}</a></p>
<p style="margin:24px 0 0;font-size:12px;color:#7a869c;word-break:break-all">${t("server.mail.timeRequest.approveLink", {minutes, url: escapeHtml(approveUrl)})}<br/>${t("server.mail.timeRequest.denyLink", {url: escapeHtml(denyUrl)})}</p>
</div></body></html>`
    }
}

// Redirect target after a one-click email decision, so the dashboard can show what happened.
// `already:` keeps who decided first visible when the second parent clicks later.
export type TimeRequestRedirect = "approved" | "denied" | "already-approved" | "already-denied" | "expired" | "invalid"
