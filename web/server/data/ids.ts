// UUID primary keys stored in D1. The app is not in production, so identifiers are strings rather than legacy ObjectIds.

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

// Create a new primary key.
export function createId(): string {
    return crypto.randomUUID()
}

// Whether a value is a UUID primary key. Case is ignored; stored ids are lowercase.
export function isId(value: unknown): value is string {
    return typeof value === "string" && uuidPattern.test(value)
}

// Stored ids are lowercase. Callers must compare against this form because SQLite equality is case-sensitive.
export function canonicalId(value: string): string {
    return value.toLowerCase()
}

// JSON path for an object key. Quoted so hyphens in UUIDs stay one path component.
export function jsonPath(key: string): string {
    return `$."${key.replaceAll('"', "")}"`
}
