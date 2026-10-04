// Minimal typings so `nuxt typecheck` can see Bun's built-in SQLite driver.
declare module "bun:sqlite" {
    interface Statement<T> {
        all(...params: (string | number | null)[]): T[]
    }

    export class Database {
        constructor(filename: string, options?: {create?: boolean})
        exec(sql: string): void
        query<T = unknown>(sql: string): Statement<T>
        readonly changes: number
        close(): void
    }
}
