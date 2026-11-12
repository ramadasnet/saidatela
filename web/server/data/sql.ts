// Cloudflare D1 access. Local development uses a SQLite file (D1's SQL dialect). When account, database and API token are set, statements go to the D1 HTTP API.
/// <reference path="./bun-sqlite.d.ts" />
import {mkdirSync} from "node:fs"
import path from "node:path"
import {Database} from "bun:sqlite"
import logger from "../utils/logger"
import {getSettings, MissingSettingError, type Settings} from "../utils/settings"
import {addedColumns, schemaStatements} from "./schema"

export type SqlValue = string | number | null

export interface SqlResult<T> {
    rows: T[]
    changes: number
}

export interface SqlStatement {
    sql: string
    params?: SqlValue[]
}

// Raised when an insert or update violates a UNIQUE constraint. Callers treat it like a duplicate-key race.
export class UniqueViolationError extends Error {
    readonly code = "UNIQUE"

    constructor(message: string) {
        super(message)
        this.name = "UniqueViolationError"
    }
}

interface RemoteD1 {
    accountId: string
    databaseId: string
    apiToken: string
}

let local: Database | undefined
let remote: RemoteD1 | undefined
let opening: Promise<void> | undefined

// Whether a thrown error is a unique-constraint failure from SQLite or D1.
export function isUniqueViolation(error: unknown): boolean {
    if (error instanceof UniqueViolationError) {
        return true
    }
    const message = error instanceof Error ? error.message : ""
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : ""
    return code === "SQLITE_CONSTRAINT_UNIQUE" || message.includes("UNIQUE constraint failed")
}

function asUniqueViolation(error: unknown): never {
    if (isUniqueViolation(error)) {
        const message = error instanceof Error ? error.message : String(error)
        throw new UniqueViolationError(message)
    }
    throw error
}

function remoteSettings(database: Settings["database"]): RemoteD1 | null {
    const {accountId, databaseId, apiToken} = database
    if (!accountId && !databaseId && !apiToken) {
        return null
    }
    if (!accountId || !databaseId || !apiToken) {
        throw new MissingSettingError("database.accountId, database.databaseId and database.apiToken")
    }
    return {accountId, databaseId, apiToken}
}

// Production is APP_ENV when set, otherwise NODE_ENV. Development and tests stay on the local file.
export function isProductionEnvironment(): boolean {
    return (process.env.APP_ENV || process.env.NODE_ENV || "development") === "production"
}

// True when a local file or remote D1 credentials are configured.
export function isDatabaseConfigured(): boolean {
    const database = getSettings().database
    return Boolean(database.localPath || database.accountId || database.databaseId || database.apiToken)
}

// SELECT and RETURNING produce rows. Other statements only report how many rows changed.
function statementReadsRows(statement: string): boolean {
    return /^\s*(select|pragma|explain)\b/i.test(statement) || /\breturning\b/i.test(statement)
}

async function connect(): Promise<void> {
    const database = getSettings().database
    const remoteConfig = remoteSettings(database)
    if (remoteConfig) {
        remote = remoteConfig
        logger.info("Database.connect", `D1 database ${remoteConfig.databaseId}`)
    } else if (isProductionEnvironment()) {
        throw new MissingSettingError("database.accountId, database.databaseId and database.apiToken")
    } else if (database.localPath) {
        const file = path.isAbsolute(database.localPath) ? database.localPath : path.resolve(process.cwd(), database.localPath)
        mkdirSync(path.dirname(file), {recursive: true})
        local = new Database(file, {create: true})
        local.exec("PRAGMA journal_mode = WAL")
        logger.info("Database.connect", `SQLite ${file}`)
    } else {
        throw new MissingSettingError("database.localPath")
    }
    for (const statement of schemaStatements) {
        await run(statement)
    }
    for (const {table, column, definition} of addedColumns) {
        const columns = await run<{name: string}>(`PRAGMA table_info(${table})`)
        if (!columns.rows.some((row) => row.name === column)) {
            await run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
        }
    }
    // Assistant sessions were replaced by MCP OAuth connections. Existing databases still carry
    // the scope column that fresh schemas no longer create; clean those rows where it exists.
    const sessionColumns = await run<{name: string}>(`PRAGMA table_info(sessions)`)
    if (sessionColumns.rows.some((row) => row.name === "scope")) {
        await run(`DELETE FROM sessions WHERE scope = 'mcp'`)
    }
    logger.info("Database.connect", "D1 schema ready")
}

async function ready(): Promise<void> {
    if (!opening) {
        opening = connect().catch((error: unknown) => {
            opening = undefined
            local?.close()
            local = undefined
            remote = undefined
            throw error
        })
    }
    await opening
}

// Apply the schema. Safe to call more than once.
export async function ensureSchema(): Promise<void> {
    await ready()
}

interface D1Response<T> {
    success?: boolean
    errors?: {message?: string}[]
    result?: {results?: T[]; success?: boolean; meta?: {changes?: number}}[]
}

async function runRemote<T>(statement: string, params: SqlValue[]): Promise<SqlResult<T>> {
    const target = remote
    if (!target) {
        throw new Error("D1 is not connected")
    }
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${target.accountId}/d1/database/${target.databaseId}/query`, {
        method: "POST",
        headers: {Authorization: `Bearer ${target.apiToken}`, "Content-Type": "application/json"},
        body: JSON.stringify({sql: statement, params})
    })
    const body = (await response.json().catch(() => ({}))) as D1Response<T>
    if (!response.ok || body.success === false || body.result?.[0]?.success === false) {
        const message =
            body.errors
                ?.map((error) => error.message)
                .filter(Boolean)
                .join("; ") || `D1 query failed (${response.status})`
        asUniqueViolation(new Error(message))
    }
    const first = body.result?.[0]
    return {rows: first?.results ?? [], changes: first?.meta?.changes ?? 0}
}

function runLocal<T>(statement: string, params: SqlValue[]): SqlResult<T> {
    if (!local) {
        throw new Error("Database is not connected")
    }
    const prepared = local.query(statement)
    if (statementReadsRows(statement)) {
        const rows = prepared.all(...params) as T[]
        // RETURNING yields one row per affected row. A plain read changes nothing.
        const changes = /\breturning\b/i.test(statement) ? rows.length : 0
        return {rows, changes}
    }
    // Bun reports the changed-row count on the statement result, not on the database.
    const result = prepared.run(...params)
    return {rows: [], changes: Number(result.changes)}
}

async function run<T>(statement: string, params: SqlValue[] = []): Promise<SqlResult<T>> {
    try {
        if (remote) {
            return await runRemote<T>(statement, params)
        }
        return runLocal<T>(statement, params)
    } catch (error) {
        asUniqueViolation(error)
    }
}

// D1 accepts at most 100 bound parameters on a single `{sql, params}` query.
const maxBoundParameters = 100

// Collapse consecutive identical inserts into multi-row statements that stay within D1's parameter limit.
// The HTTP query API takes `{sql, params}`; a `{batch: ...}` body is not a reliable way to send parameters.
export function packStatements(statements: SqlStatement[]): SqlStatement[] {
    const packed: SqlStatement[] = []
    let index = 0
    while (index < statements.length) {
        const current = statements[index]
        if (!current) {
            break
        }
        const width = current.params?.length ?? 0
        const values = current.sql.match(/VALUES\s*(\((?:\?(?:,\s*)?)*\))/i)
        const canPack = width > 0 && width <= maxBoundParameters && values && (current.sql.match(/VALUES/gi) ?? []).length === 1
        if (!canPack || !values) {
            packed.push(current)
            index++
            continue
        }
        const rowsPerStatement = Math.floor(maxBoundParameters / width)
        const group: SqlStatement[] = [current]
        let next = index + 1
        while (next < statements.length && group.length < rowsPerStatement) {
            const candidate = statements[next]
            if (!candidate || candidate.sql !== current.sql || (candidate.params?.length ?? 0) !== width) {
                break
            }
            group.push(candidate)
            next++
        }
        if (group.length === 1) {
            packed.push(current)
        } else {
            const tuple = values[1]
            packed.push({sql: current.sql.replace(values[0], `VALUES ${group.map(() => tuple).join(", ")}`), params: group.flatMap((statement) => statement.params ?? [])})
        }
        index = next
    }
    return packed
}

// Run several statements together. Locally they share one transaction. Remotely each packed statement uses the single-query payload.
export async function batch(statements: SqlStatement[]): Promise<void> {
    if (statements.length === 0) {
        return
    }
    await ready()
    try {
        const packed = packStatements(statements)
        if (remote) {
            for (const statement of packed) {
                await runRemote(statement.sql, statement.params ?? [])
            }
            return
        }
        if (!local) {
            throw new Error("Database is not connected")
        }
        local.transaction(() => {
            for (const statement of packed) {
                runLocal(statement.sql, statement.params ?? [])
            }
        })()
    } catch (error) {
        asUniqueViolation(error)
    }
}

// Run one statement and return its rows and change count.
export async function query<T>(statement: string, params: SqlValue[] = []): Promise<SqlResult<T>> {
    await ready()
    return run<T>(statement, params)
}

// Run one statement and return the first row.
export async function one<T>(statement: string, params: SqlValue[] = []): Promise<T | null> {
    const result = await query<T>(statement, params)
    return result.rows[0] ?? null
}

// Run one statement and return how many rows it changed.
export async function execute(statement: string, params: SqlValue[] = []): Promise<number> {
    const result = await query(statement, params)
    return result.changes
}

// Readiness check used by the probe.
export async function pingDatabase(): Promise<void> {
    await query("SELECT 1 AS ok")
}

// Delete rows that have passed their retention window. SQLite has no TTL indexes; reads also ignore expired rows.
export async function purgeExpired(now = new Date()): Promise<void> {
    const day = 24 * 60 * 60 * 1000
    const retention = getSettings().devices
    const instant = now.toISOString()
    const ago = (days: number) => new Date(now.getTime() - days * day).toISOString()
    await execute(`DELETE FROM sessions WHERE expires_at <= ?`, [instant])
    await execute(`DELETE FROM login_tokens WHERE expires_at <= ?`, [instant])
    await execute(`DELETE FROM oauth_transactions WHERE expires_at <= ?`, [instant])
    await execute(`DELETE FROM family_invites WHERE expires_at <= ?`, [instant])
    await execute(`DELETE FROM time_requests WHERE expires_at <= ?`, [ago(1)])
    // Longer than any bonus period (a calendar month).
    await execute(`DELETE FROM bonus_uses WHERE created_at <= ?`, [ago(40)])
    await execute(`DELETE FROM device_commands WHERE created_at <= ?`, [ago(7)])
    await execute(`DELETE FROM events WHERE at <= ?`, [ago(retention.eventsRetentionDays)])
    await execute(`DELETE FROM usage_days WHERE updated_at <= ?`, [ago(retention.usageRetentionDays)])
    await execute(`DELETE FROM app_usage WHERE updated_at <= ?`, [ago(retention.usageRetentionDays)])
    // Read notifications go 60 days after being read; unread ones get 180 days from creation to be seen.
    await execute(`DELETE FROM notifications WHERE read_at <= ?`, [ago(60)])
    await execute(`DELETE FROM notifications WHERE read_at IS NULL AND created_at <= ?`, [ago(180)])
    await execute(`DELETE FROM webhook_events WHERE processed_at <= ?`, [ago(90)])
    await execute(`DELETE FROM oauth_authorizations WHERE expires_at <= ?`, [instant])
    await execute(`DELETE FROM mcp_connections WHERE refresh_expires_at <= ?`, [instant])
    // Only cached metadata document clients are safe to drop (they are fetched again on demand);
    // registered (DCR) clients keep their client_id so they can reconnect after a revocation.
    await execute(`DELETE FROM oauth_clients WHERE kind = 'cimd' AND created_at <= ? AND id NOT IN (SELECT client_id FROM mcp_connections) AND id NOT IN (SELECT client_id FROM oauth_authorizations)`, [ago(30)])
}

// Close the local database and drop cached connection state.
export async function closeDatabase(): Promise<void> {
    if (local) {
        logger.info("Database.close", "Closing SQLite database")
        local.close()
    }
    local = undefined
    remote = undefined
    opening = undefined
}
