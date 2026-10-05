// Minimal typings so `nuxt typecheck` can see Bun's built-in SQLite driver.
declare module "bun:sqlite" {
    interface Statement<T> {
        all(...params: (string | number | null)[]): T[]
        run(...params: (string | number | null)[]): {changes: number; lastInsertRowid: number | bigint}
    }

    export class Database {
        constructor(filename: string, options?: {create?: boolean})
        exec(sql: string): void
        query<T = unknown>(sql: string): Statement<T>
        transaction<T>(fn: () => T): () => T
        close(): void
    }
}
