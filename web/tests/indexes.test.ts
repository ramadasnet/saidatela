// Identifier format and unique-constraint classification.
import {describe, expect, test} from "bun:test"
import {createId, isId} from "../server/data/ids"
import {isUniqueViolation, UniqueViolationError} from "../server/data/sql"

describe("identifiers", () => {
    test("accepts generated ids and rejects anything else", () => {
        expect(isId(createId())).toBe(true)
        expect(isId("507f1f77bcf86cd799439011")).toBe(false)
        expect(isId("")).toBe(false)
        expect(isId(null)).toBe(false)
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
