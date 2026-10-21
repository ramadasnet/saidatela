// Identifier format and unique-constraint classification.
import {describe, expect, test} from "bun:test"
import {canonicalId, createId, isId} from "../server/data/ids"
import {isUniqueViolation, packStatements, UniqueViolationError} from "../server/data/sql"

describe("identifiers", () => {
    test("accepts generated ids and rejects anything else", () => {
        expect(isId(createId())).toBe(true)
        expect(isId(createId().toUpperCase())).toBe(true)
        expect(canonicalId("AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA")).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
        expect(isId("507f1f77bcf86cd799439011")).toBe(false)
        expect(isId("")).toBe(false)
        expect(isId(null)).toBe(false)
    })
})

describe("packed writes", () => {
    test("keeps each D1 statement within 100 bound parameters", () => {
        const sql =
            "INSERT INTO app_usage (id, family_id, child_id, device_id, date, app_id, used_seconds, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(child_id, device_id, date, app_id) DO UPDATE SET used_seconds = MAX(app_usage.used_seconds, excluded.used_seconds)"
        const packed = packStatements(Array.from({length: 20}, (_, index) => ({sql, params: [String(index), "f", "c", "d", "2026-10-05", `app-${index}`, index, "t"]})))
        expect(packed.length).toBe(2)
        expect(packed.every((statement) => (statement.params?.length ?? 0) <= 100)).toBe(true)
        expect(packed[0].sql.startsWith("INSERT INTO app_usage")).toBe(true)
        expect(packed[0].sql).not.toContain("batch")
    })
})

describe("unique violations", () => {
    test("recognizes SQLite and D1 duplicate-key errors", () => {
        expect(isUniqueViolation(new UniqueViolationError("UNIQUE constraint failed: users.email"))).toBe(true)
        expect(isUniqueViolation({code: "SQLITE_CONSTRAINT_UNIQUE"})).toBe(true)
        expect(isUniqueViolation(new Error("UNIQUE constraint failed: time_requests.pending_date"))).toBe(true)
        expect(isUniqueViolation(new Error("D1 query failed (500)"))).toBe(false)
        expect(isUniqueViolation({code: "SQLITE_CONSTRAINT_NOTNULL"})).toBe(false)
    })
})
