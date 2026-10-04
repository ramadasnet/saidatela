// MCP protocol, name resolution, usage summaries and the account preference gate.
import {describe, expect, test} from "bun:test"
import {isMcpEnabled} from "../server/domain/account/preferences"
import {assistantSessionMatches, decideSessionAccess, readSessionToken} from "../server/domain/auth/session"
import {appUsageLookupIndex} from "../server/data/collections"
import {deviceConfigForState, nextAllowAllDeadline} from "../server/domain/devices/allow-apps"
import {McpToolError} from "../server/domain/mcp/errors"
import {appBlockedEventData, appsAllowedEventData, commitAppsBlocked, describeAppUsage, describeScreenTime, screenTimeByDevice, screenTimeDays, withAppsBlocked} from "../server/domain/mcp/present"
import {handleMcpBody, handleMcpMessage, isJsonContentType} from "../server/domain/mcp/protocol"
import {normalizeLabel, resolveApps, resolveNamed, resolveUsageRange} from "../server/domain/mcp/resolve"
import {mcpTools} from "../server/domain/mcp/tools"
import {sumAppUsage} from "../server/domain/usage/app-usage"
import {defaultChildConfig} from "../shared/screen-time"

const tools = mcpTools

describe("account preference", () => {
    test("MCP is off unless the parent has enabled it", () => {
        expect(isMcpEnabled({})).toBe(false)
        expect(isMcpEnabled({preferences: {mcpEnabled: false}})).toBe(false)
        expect(isMcpEnabled({preferences: {mcpEnabled: true}})).toBe(true)
    })
})

describe("session token", () => {
    test("prefers the dashboard cookie and otherwise accepts a bearer session", () => {
        expect(readSessionToken("cookie-token", "Bearer other")).toBe("cookie-token")
        expect(readSessionToken(undefined, "Bearer agent-token")).toBe("agent-token")
        expect(readSessionToken(undefined, "bearer agent-token")).toBe("agent-token")
        expect(readSessionToken(undefined, "Basic agent-token")).toBeUndefined()
        expect(readSessionToken(undefined, undefined)).toBeUndefined()
    })

    test("assistant sessions are refused on the dashboard and revoked when MCP is off", () => {
        expect(decideSessionAccess({audience: "dashboard", mcpEnabled: true})).toEqual({ok: true})
        expect(decideSessionAccess({scope: "mcp", audience: "dashboard", mcpEnabled: true})).toEqual({ok: false, statusCode: 401, statusMessage: "Authentication required", revoke: false})
        expect(decideSessionAccess({scope: "mcp", audience: "mcp", mcpEnabled: true})).toEqual({ok: true})
        expect(decideSessionAccess({audience: "mcp", mcpEnabled: true})).toEqual({ok: true})
        expect(decideSessionAccess({scope: "mcp", audience: "mcp", mcpEnabled: false})).toMatchObject({ok: false, statusCode: 403, revoke: true})
        expect(decideSessionAccess({audience: "mcp", mcpEnabled: false})).toMatchObject({ok: false, statusCode: 403, revoke: false})
        expect(decideSessionAccess({scope: "mcp", audience: "mcp", mcpEnabled: true, sessionGeneration: 0, userGeneration: 1})).toMatchObject({ok: false, statusCode: 403, revoke: true})
        expect(assistantSessionMatches({mcpEnabled: true, sessionGeneration: 2, userGeneration: 2})).toBe(true)
        expect(assistantSessionMatches({mcpEnabled: true, sessionGeneration: 0, userGeneration: 1})).toBe(false)
        expect(assistantSessionMatches({mcpEnabled: false, sessionGeneration: 1, userGeneration: 1})).toBe(false)
    })

    test("accepts JSON content types without regard to case or charset", () => {
        expect(isJsonContentType("application/json")).toBe(true)
        expect(isJsonContentType("Application/JSON")).toBe(true)
        expect(isJsonContentType("application/json; charset=utf-8")).toBe(true)
        expect(isJsonContentType("text/plain")).toBe(false)
        expect(isJsonContentType("application/jsonstuff")).toBe(false)
        expect(isJsonContentType(undefined)).toBe(false)
    })
})

describe("names", () => {
    test("matches the names parents use", () => {
        expect(normalizeLabel("Jack's")).toBe("jack")
        const children = [
            {id: "joe", name: "Joe"},
            {id: "anna", name: "Anna"}
        ]
        expect(resolveNamed(children, "joe", "child").id).toBe("joe")
        expect(resolveNamed(children, "Jo", "child").id).toBe("joe")
        expect(resolveNamed([{id: "tablet", name: "Jane's tablet"}], "tablet", "device").name).toBe("Jane's tablet")
        expect(resolveNamed([{id: "tanaka", name: "田中"}], "田中", "child").id).toBe("tanaka")
        expect(resolveNamed([{id: "sofia", name: "София"}], "софия", "child").id).toBe("sofia")
        expect(() => resolveNamed([...children, {id: "joey", name: "Joey"}], "Jo", "child")).toThrow(/more than one child/)
        expect(() => resolveNamed(children, "Sam", "child")).toThrow(/Known children: Joe, Anna/)
        expect(() =>
            resolveNamed(
                [
                    {id: "a", name: "Kitchen tablet"},
                    {id: "b", name: "School tablet"}
                ],
                "tablet",
                "device"
            )
        ).toThrow(/more than one device/)
    })

    test("resolves apps by display name and by everyday aliases", () => {
        const installed = [
            {appId: "com.whatsapp", name: "WhatsApp"},
            {appId: "com.google.android.apps.maps", name: "Google Maps"},
            {appId: "com.google.android.apps.photos", name: "Google Photos"}
        ]
        expect(resolveApps(installed, "WhatsApp")).toEqual({appIds: ["com.whatsapp"], label: "WhatsApp"})
        expect(resolveApps(installed, "YouTube").appIds).toContain("com.google.android.youtube")
        expect(resolveApps([{appId: "com.google.android.youtube", name: "YouTube"}], "youtube").appIds).toEqual(["com.google.android.youtube"])
        expect(() => resolveApps(installed, "Google")).toThrow(/more than one app/)
        expect(() => resolveApps(installed, "Minecraft")).toThrow(/No app named/)
    })
})

describe("usage ranges", () => {
    test("last week is the previous Monday to Sunday", () => {
        expect(resolveUsageRange("2026-09-25", {period: "last_week"})).toEqual({from: "2026-09-14", to: "2026-09-20", label: "2026-09-14 to 2026-09-20"})
        expect(resolveUsageRange("2026-09-25", {period: "yesterday"})).toEqual({from: "2026-09-24", to: "2026-09-24", label: "2026-09-24"})
        expect(resolveUsageRange("2026-09-25", {from: "2026-09-01", to: "2026-09-03"}).from).toBe("2026-09-01")
        expect(() => resolveUsageRange("2026-09-25", {from: "2026-09-03", to: "2026-09-01"})).toThrow(/start date/)
        expect(() => resolveUsageRange("2026-09-25", {period: "fortnight"})).toThrow(/period must be/)
        expect(() => resolveUsageRange("2026-09-25", {from: "2026-02-30"})).toThrow(/does not exist/)
        expect(() => resolveUsageRange("2026-09-25", {from: "2026-13-01"})).toThrow(/does not exist/)
        expect(() => resolveUsageRange("2026-09-25", {to: "2026-02-00"})).toThrow(/does not exist/)
        expect(() => resolveUsageRange("2026-09-25", {from: "2026-02-29"})).toThrow(/does not exist/)
        expect(resolveUsageRange("2026-09-25", {from: "2024-02-29"}).from).toBe("2024-02-29")
        expect(() => resolveUsageRange("2026-09-25", {from: "09-01-2026"})).toThrow(/YYYY-MM-DD/)
    })
})

describe("usage text", () => {
    test("sums screen time across devices and fills empty days", () => {
        const stored = [
            {date: "2026-09-14", devices: {phone: 3600, tablet: 1800}},
            {date: "2026-09-16", devices: {phone: 600}}
        ]
        const days = screenTimeDays(stored, "2026-09-14", "2026-09-20")
        expect(days.slice(0, 3)).toEqual([
            {date: "2026-09-14", usedSeconds: 5400},
            {date: "2026-09-15", usedSeconds: 0},
            {date: "2026-09-16", usedSeconds: 600}
        ])
        expect(days).toHaveLength(7)
        expect(days[6]).toEqual({date: "2026-09-20", usedSeconds: 0})
        const byDevice = screenTimeByDevice(
            stored,
            new Map([
                ["phone", "Pixel"],
                ["tablet", "Jane's tablet"]
            ])
        )
        expect(byDevice).toEqual([
            {name: "Pixel", usedSeconds: 4200},
            {name: "Jane's tablet", usedSeconds: 1800}
        ])
        const text = describeScreenTime("Joe", {from: "2026-09-14", to: "2026-09-20", label: "2026-09-14 to 2026-09-20"}, days, byDevice)
        expect(text).toContain("Joe used 1h 40m of screen time from 2026-09-14 to 2026-09-20.")
        expect(text).toContain("- 2026-09-20: 0m")
        expect(text).toContain("Pixel")
    })

    test("sums per-app totals and says when nothing was reported", () => {
        const days = sumAppUsage(
            [
                {date: "2026-09-24", usedSeconds: 600},
                {date: "2026-09-24", usedSeconds: 300}
            ],
            "2026-09-24",
            "2026-09-24"
        )
        expect(days).toEqual([{date: "2026-09-24", usedSeconds: 900}])
        expect(describeAppUsage("Anna", "WhatsApp", {from: "2026-09-24", to: "2026-09-24", label: "2026-09-24"}, days)).toContain("Anna spent 15m on WhatsApp on 2026-09-24.")
        const empty = describeAppUsage("Anna", "WhatsApp", {from: "2026-09-24", to: "2026-09-24", label: "2026-09-24"}, [{date: "2026-09-24", usedSeconds: 0}])
        expect(empty).toContain("No per-app usage has been reported")
    })
})

describe("actions", () => {
    test("blocking an app keeps other policies and records a timeline payload", () => {
        const current = defaultChildConfig(120, {start: "08:00", end: "21:00"})
        current.apps = [{appId: "com.whatsapp", policy: "allow_always"}]
        const next = withAppsBlocked(current, ["com.google.android.youtube"])
        expect(next.apps).toEqual([
            {appId: "com.whatsapp", policy: "allow_always"},
            {appId: "com.google.android.youtube", policy: "block"}
        ])
        expect(appBlockedEventData("YouTube", ["com.google.android.youtube"], "Pat").source).toBe("mcp")
    })

    test("a concurrent block is kept when this block retries", async () => {
        const initial = defaultChildConfig(120, {start: "08:00", end: "21:00"})
        let stored = {config: initial, updatedAt: new Date("2026-01-01T00:00:00.000Z")}
        let raced = false
        const next = await commitAppsBlocked(
            ["com.google.android.youtube"],
            async () => stored,
            async (config, expectedUpdatedAt, now) => {
                if (!raced) {
                    raced = true
                    stored = {config: withAppsBlocked(stored.config, ["com.whatsapp"]), updatedAt: new Date("2026-01-01T00:00:01.000Z")}
                    return false
                }
                if (stored.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
                    return false
                }
                stored = {config, updatedAt: now}
                return true
            }
        )
        expect(next.apps).toEqual([
            {appId: "com.whatsapp", policy: "block"},
            {appId: "com.google.android.youtube", policy: "block"}
        ])
        expect(stored.config.apps).toEqual(next.apps)
        expect(stored.updatedAt.getTime()).toBeGreaterThan(new Date("2026-01-01T00:00:01.000Z").getTime())
    })

    test("a block writes a timestamp later than the one it read", async () => {
        const future = new Date(Date.now() + 60_000)
        let stored = {config: defaultChildConfig(120, {start: "08:00", end: "21:00"}), updatedAt: future}
        await commitAppsBlocked(
            ["com.whatsapp"],
            async () => stored,
            async (config, expectedUpdatedAt, now) => {
                expect(now.getTime()).toBe(expectedUpdatedAt.getTime() + 1)
                stored = {config, updatedAt: now}
                return true
            }
        )
        expect(stored.updatedAt.getTime()).toBe(future.getTime() + 1)
    })

    test("allow-all keeps the stored rules, including the Settings block", () => {
        const current = {
            ...defaultChildConfig(120, {start: "08:00", end: "21:00"}),
            apps: [
                {appId: "com.whatsapp", policy: "allow_always" as const},
                {appId: "com.google.android.youtube", policy: "block" as const}
            ],
            system: {settingsBlocked: true, storeBlocked: true},
            schedules: [{id: "sch_1", name: "Night", days: ["sun" as const], start: "20:00", end: "21:00", action: "block_all" as const, apps: []}]
        }
        expect(deviceConfigForState(current)).toBe(current)
        expect(current.system.settingsBlocked).toBe(true)
        expect(current.schedules).toHaveLength(1)
        expect(current.apps).toHaveLength(2)
        const until = new Date("2026-09-17T22:00:00.000Z")
        expect(appsAllowedEventData(until, "Pat")).toEqual({until: until.toISOString(), by: "Pat", source: "mcp"})
        const now = new Date("2026-09-16T18:00:00.000Z")
        const newer = new Date("2026-09-17T22:00:00.000Z")
        expect(nextAllowAllDeadline(true, newer, now)).toBeNull()
        expect(nextAllowAllDeadline(false, newer, now)).toBe(newer)
        expect(nextAllowAllDeadline(false, new Date("2026-09-16T12:00:00.000Z"), now)).toBeNull()
    })

    test("app usage lookup index filters by app before the date range", () => {
        expect(Object.keys(appUsageLookupIndex)).toEqual(["childId", "appId", "date"])
    })
})

describe("MCP protocol", () => {
    test("lists the tools that answer the parent questions", async () => {
        const response = await handleMcpMessage({jsonrpc: "2.0", id: 1, method: "tools/list"}, tools, async () => "")
        expect(response && "result" in response ? (response.result as {tools: {name: string}[]}).tools.map((tool) => tool.name) : []).toEqual(["get_screen_time", "get_app_usage", "block_app", "allow_all_apps"])
    })

    test("initialize describes the server and echoes a supported protocol version", async () => {
        const response = await handleMcpMessage({jsonrpc: "2.0", id: 1, method: "initialize", params: {protocolVersion: "2025-03-26"}}, tools, async () => "")
        expect(response && "result" in response ? response.result : null).toMatchObject({protocolVersion: "2025-03-26", serverInfo: {name: "saidatela"}})
    })

    test("tool results and tool failures stay inside the JSON-RPC result", async () => {
        const ok = await handleMcpMessage({jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: "get_screen_time", arguments: {child: "Joe"}}}, tools, async () => "Joe used 1h")
        expect(ok && "result" in ok ? ok.result : null).toEqual({content: [{type: "text", text: "Joe used 1h"}], isError: false})
        const failed = await handleMcpMessage({jsonrpc: "2.0", id: 3, method: "tools/call", params: {name: "block_app", arguments: {}}}, tools, async () => {
            throw new McpToolError('No child named "". Known childs: Joe')
        })
        expect(failed && "result" in failed ? failed.result : null).toMatchObject({isError: true})
        const leaked = await handleMcpMessage({jsonrpc: "2.0", id: 9, method: "tools/call", params: {name: "get_screen_time", arguments: {child: "Joe"}}}, tools, async () => {
            throw new Error("MongoServerError: connection refused at 10.0.0.8")
        })
        expect(leaked && "error" in leaked ? leaked.error.message : "").toBe("Internal error")
        expect(JSON.stringify(leaked)).not.toContain("10.0.0.8")
    })

    test("unknown tools and notifications", async () => {
        const unknown = await handleMcpMessage({jsonrpc: "2.0", id: 4, method: "tools/call", params: {name: "delete_family"}}, tools, async () => "")
        expect(unknown && "error" in unknown ? unknown.error.code : 0).toBe(-32602)
        const note = await handleMcpBody([{jsonrpc: "2.0", method: "notifications/initialized"}], tools, async () => "nope")
        expect(note).toBeNull()
    })
})
