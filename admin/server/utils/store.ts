// Admin-only D1 tables (staff sessions, Google sign-in transactions, audit log) and request helpers.
// They live in the same database as the web app; the web app never reads them.
import {createError, getQuery, getRouterParam, type H3Event} from "h3"
import {createId, isId, canonicalId} from "../../../web/server/data/ids"
import {iso, jsonParse, jsonText} from "../../../web/server/data/rows"
import {ensureSchema, execute, one, query} from "../../../web/server/data/sql"
import {renewingStatuses} from "../../../web/server/domain/billing/stripe"
import logger from "../../../web/server/utils/logger"
import type {AdminIdentity, AuditEntry, AuditList} from "../../shared/contracts"

export const deletionBlockedByMembers = "Remove the other parents from this family first, or delete their accounts"
export const deletionBlockedByBilling = "Cancel the renewing subscription first"
const familyTables = ["device_commands", "app_usage", "usage_days", "bonus_uses", "time_requests", "events", "notifications", "ai_recommendations", "devices", "children", "family_invites"]
const ownerFamily = "(SELECT id FROM families WHERE id = OLD.family_id AND owner_user_id = OLD.id)"

// D1's HTTP queries commit individually. The trigger makes the guards and deletes one statement.
const deleteUserTrigger = `CREATE TRIGGER IF NOT EXISTS admin_delete_user INSTEAD OF DELETE ON admin_deletable_users BEGIN
        SELECT RAISE(ABORT, '${deletionBlockedByMembers}')
            WHERE EXISTS (SELECT 1 FROM users WHERE family_id = ${ownerFamily} AND id <> OLD.id);
        SELECT RAISE(ABORT, '${deletionBlockedByBilling}')
            WHERE EXISTS (SELECT 1 FROM families WHERE id = ${ownerFamily} AND stripe_subscription_status IN (${[...renewingStatuses].map((status) => `'${status}'`).join(", ")}));
        DELETE FROM mcp_connections WHERE user_id = OLD.id;
        DELETE FROM oauth_authorizations WHERE user_id = OLD.id;
        DELETE FROM push_subscriptions WHERE user_id = OLD.id;
        DELETE FROM sessions WHERE user_id = OLD.id;
        DELETE FROM login_tokens WHERE email = OLD.email;
        ${familyTables.map((table) => `DELETE FROM ${table} WHERE family_id = ${ownerFamily};`).join("\n        ")}
        DELETE FROM families WHERE id = ${ownerFamily};
        DELETE FROM users WHERE id = OLD.id;
    END`

const statements = [
    `CREATE TABLE IF NOT EXISTS admin_sessions (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS admin_logins (
        id TEXT PRIMARY KEY,
        state_hash TEXT NOT NULL UNIQUE,
        browser_hash TEXT NOT NULL,
        code_verifier TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS admin_audit (
        id TEXT PRIMARY KEY,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT NOT NULL,
        details TEXT,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        finished_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS admin_audit_created ON admin_audit (created_at)`,
    `CREATE VIEW IF NOT EXISTS admin_deletable_users AS SELECT id, email, family_id FROM users`,
    deleteUserTrigger
]

/** Apply the web schema (idempotent) and the admin tables. */
export async function ensureAdminSchema(): Promise<void> {
    await ensureSchema()
    // CREATE TRIGGER IF NOT EXISTS keeps an older body, so replace a trigger whose definition changed. Until it is
    // recreated (a separate D1 query) deleting through the view fails as a whole, so nothing is left half deleted.
    const trigger = await one<{sql: string}>(`SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'admin_delete_user'`)
    if (trigger && triggerDefinition(trigger.sql) !== triggerDefinition(deleteUserTrigger)) {
        await execute(`DROP TRIGGER IF EXISTS admin_delete_user`)
    }
    for (const statement of statements) {
        await execute(statement)
    }
}

// SQLite stores a trigger without IF NOT EXISTS and with normalized spacing after the leading keywords.
function triggerDefinition(sql: string): string {
    return sql
        .replace(/\s+/g, " ")
        .replace(/^CREATE TRIGGER (?:IF NOT EXISTS )?/i, "CREATE TRIGGER ")
        .trim()
}

/** Delete expired staff sessions and sign-in transactions. Reads ignore them already. */
export async function purgeAdminRows(now = new Date()): Promise<void> {
    await execute(`DELETE FROM admin_sessions WHERE expires_at <= ?`, [iso(now)])
    await execute(`DELETE FROM admin_logins WHERE expires_at <= ?`, [iso(now)])
}

// ---- Sessions and sign-in transactions ----

export async function insertAdminSession(tokenHash: string, identity: AdminIdentity, expiresAt: Date): Promise<void> {
    await execute(`INSERT INTO admin_sessions (id, token_hash, email, name, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`, [createId(), tokenHash, identity.email, identity.name, iso(new Date()), iso(expiresAt)])
}

export async function findAdminSession(tokenHash: string): Promise<AdminIdentity | null> {
    return one<AdminIdentity>(`SELECT email, name FROM admin_sessions WHERE token_hash = ? AND expires_at > ?`, [tokenHash, iso(new Date())])
}

export async function deleteAdminSession(tokenHash: string): Promise<void> {
    await execute(`DELETE FROM admin_sessions WHERE token_hash = ?`, [tokenHash])
}

/** Sign an address out of every admin session (it lost admin access). */
export async function deleteAdminSessionsFor(email: string): Promise<void> {
    await execute(`DELETE FROM admin_sessions WHERE email = ?`, [email])
}

export async function insertAdminLogin(stateHash: string, browserHash: string, codeVerifier: string, expiresAt: Date): Promise<void> {
    await execute(`INSERT INTO admin_logins (id, state_hash, browser_hash, code_verifier, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`, [createId(), stateHash, browserHash, codeVerifier, iso(new Date()), iso(expiresAt)])
}

/** Consume a sign-in transaction once; it must belong to the same browser and still be valid. */
export async function consumeAdminLogin(stateHash: string, browserHash: string): Promise<{codeVerifier: string} | null> {
    const row = await one<{code_verifier: string}>(`DELETE FROM admin_logins WHERE state_hash = ? AND browser_hash = ? AND expires_at > ? RETURNING code_verifier`, [stateHash, browserHash, iso(new Date())])
    return row ? {codeVerifier: row.code_verifier} : null
}

// ---- Audit log ----

interface AuditRow {
    id: string
    actor: string
    action: string
    target: string
    details: string | null
    status: AuditEntry["status"]
    created_at: string
    finished_at: string | null
}

function auditFromRow(row: AuditRow, withDetails: boolean): AuditEntry {
    return {
        id: row.id,
        actor: row.actor,
        action: row.action,
        target: row.target,
        status: row.status,
        ...(withDetails && row.details ? {details: jsonParse<unknown>(row.details, null)} : {}),
        createdAt: row.created_at,
        ...(row.finished_at ? {finishedAt: row.finished_at} : {})
    }
}

function actor(event: H3Event): string {
    const admin = event.context.admin as AdminIdentity | undefined
    if (!admin) {
        throw createError({statusCode: 401, statusMessage: "Admin sign-in required"})
    }
    return admin.email
}

/** Record an admin action that has no outcome to wait for (for example viewing consented family data). */
export async function recordAudit(event: H3Event, action: string, target: string, details?: unknown): Promise<void> {
    const now = iso(new Date())
    await execute(`INSERT INTO admin_audit (id, actor, action, target, details, status, created_at, finished_at) VALUES (?, ?, ?, ?, ?, 'succeeded', ?, ?)`, [
        createId(),
        actor(event),
        action,
        target,
        details === undefined ? null : jsonText(details),
        now,
        now
    ])
}

/**
 * Keep a durable intent record before a privileged mutation starts, then its outcome.
 * @param event Request of the signed-in admin.
 * @param action Dotted action name, e.g. "user.delete".
 * @param target Identifier of the affected record.
 * @param details Small JSON context. Never pass secrets or child data.
 * @param work The mutation.
 */
export async function audited<T>(event: H3Event, action: string, target: string, details: unknown, work: () => Promise<T>): Promise<T> {
    const id = createId()
    const who = actor(event)
    await execute(`INSERT INTO admin_audit (id, actor, action, target, details, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)`, [id, who, action, target, details === undefined ? null : jsonText(details), iso(new Date())])
    try {
        const result = await work()
        await execute(`UPDATE admin_audit SET status = 'succeeded', finished_at = ? WHERE id = ?`, [iso(new Date()), id])
        logger.info("Admin.audit", who, action, target)
        return result
    } catch (error) {
        await execute(`UPDATE admin_audit SET status = 'failed', finished_at = ? WHERE id = ?`, [iso(new Date()), id]).catch(() => undefined)
        logger.warn("Admin.audit", who, action, target, "Failed", error)
        throw error
    }
}

/** Latest audit entries without details (dashboard). */
export async function recentAudit(limit: number): Promise<AuditEntry[]> {
    const result = await query<AuditRow>(`SELECT * FROM admin_audit ORDER BY created_at DESC, id DESC LIMIT ?`, [limit])
    return result.rows.map((row) => auditFromRow(row, false))
}

/** Paginated audit log, filtered by actor and action prefix. */
export async function listAudit(event: H3Event): Promise<AuditList> {
    const {page, offset} = pageQuery(event)
    const params = getQuery(event)
    const where: string[] = []
    const values: (string | number)[] = []
    if (typeof params.actor === "string" && params.actor.trim()) {
        where.push(`actor = ?`)
        values.push(params.actor.trim().toLowerCase())
    }
    if (typeof params.action === "string" && params.action.trim()) {
        where.push(`action LIKE ? ESCAPE '\\'`)
        values.push(`${likeEscape(params.action.trim())}%`)
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : ""
    const [rows, total] = await Promise.all([
        query<AuditRow>(`SELECT * FROM admin_audit ${clause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, [...values, pageSize, offset]),
        one<{total: number}>(`SELECT COUNT(*) AS total FROM admin_audit ${clause}`, values)
    ])
    return {items: rows.rows.map((row) => auditFromRow(row, true)), total: total?.total ?? 0, page, pageSize}
}

// ---- Request helpers ----

export const pageSize = 25

/** Bounded 1-based page from the `page` query parameter. */
export function pageQuery(event: H3Event): {page: number; offset: number} {
    const value = Number(getQuery(event).page)
    const page = Number.isInteger(value) && value >= 1 && value <= 100_000 ? value : 1
    return {page, offset: (page - 1) * pageSize}
}

/** Trimmed string query parameter, at most 200 characters. */
export function textQuery(event: H3Event, name: string): string {
    const value = getQuery(event)[name]
    return typeof value === "string" ? value.trim().slice(0, 200) : ""
}

/** Escape LIKE wildcards in user input (used with ESCAPE '\'). */
export function likeEscape(value: string): string {
    return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}

/** Canonical UUID route parameter, 400 otherwise. */
export function routeUuid(event: H3Event, name: string): string {
    const value = getRouterParam(event, name)
    if (!isId(value)) {
        throw createError({statusCode: 400, statusMessage: "Invalid identifier"})
    }
    return canonicalId(value)
}
