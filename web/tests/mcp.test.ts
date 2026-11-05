// MCP protocol, name resolution, usage summaries and the account preference gate.
import {describe, expect, test} from "bun:test"

// Domain code raises HTTP failures through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {isMcpEnabled} = await import("../server/domain/account/preferences")
const {assistantSessionMatches, assertFamilyOwner, decideSessionAccess, readSessionToken} = await import("../server/domain/auth/session")
const {appUsageLookupColumns} = await import("../server/data/schema")
const {deviceConfigForState, nextAllowAllDeadline} = await import("../server/domain/devices/allow-apps")
const {asMcpToolError, McpToolError} = await import("../server/domain/mcp/errors")
const {appBlockedEventData, appsAllowedEventData, commitAppsBlocked, describeAppUsage, describeScreenTime, screenTimeByDevice, screenTimeDays, withAppsBlocked} = await import("../server/domain/mcp/present")
const {handleMcpBody, handleMcpMessage, isJsonContentType} = await import("../server/domain/mcp/protocol")
const {normalizeLabel, resolveApps, resolveFamilyDevice, resolveNamed, resolveUsageRange} = await import("../server/domain/mcp/resolve")
const {toolCalls} = await import("../server/domain/mcp/handlers")
const {callMcpTool, mcpTools} = await import("../server/domain/mcp/tools")
const {planLimits} = await import("../server/domain/family/entitlement")
const {sumAppUsage} = await import("../server/domain/usage/app-usage")
const {defaultChildConfig} = await import("../shared/screen-time")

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
        expect(decideSessionAccess({audience: "dashboard", mcpEnabled: true, planAllowsMcp: true})).toEqual({ok: true})
        expect(decideSessionAccess({scope: "mcp", audience: "dashboard", mcpEnabled: true, planAllowsMcp: true})).toEqual({ok: false, statusCode: 401, statusMessage: "Authentication required", messageKey: "server.errors.authRequired", revoke: false})
        expect(decideSessionAccess({scope: "mcp", audience: "mcp", mcpEnabled: true, planAllowsMcp: true})).toEqual({ok: true})
        expect(decideSessionAccess({audience: "mcp", mcpEnabled: true, planAllowsMcp: true})).toEqual({ok: true})
        expect(decideSessionAccess({scope: "mcp", audience: "mcp", mcpEnabled: false, planAllowsMcp: true})).toMatchObject({ok: false, statusCode: 403, revoke: true})
        expect(decideSessionAccess({audience: "mcp", mcpEnabled: false, planAllowsMcp: true})).toMatchObject({ok: false, statusCode: 403, revoke: false})
        expect(decideSessionAccess({scope: "mcp", audience: "mcp", mcpEnabled: true, planAllowsMcp: true, sessionGeneration: 0, userGeneration: 1})).toMatchObject({ok: false, statusCode: 403, revoke: true})
        expect(assistantSessionMatches({mcpEnabled: true, sessionGeneration: 2, userGeneration: 2})).toBe(true)
        expect(assistantSessionMatches({mcpEnabled: true, sessionGeneration: 0, userGeneration: 1})).toBe(false)
        expect(assistantSessionMatches({mcpEnabled: false, sessionGeneration: 1, userGeneration: 1})).toBe(false)
    })

    test("a plan without MCP is refused, and assistant sessions are revoked like the MCP off case", () => {
        expect(decideSessionAccess({audience: "mcp", mcpEnabled: true, planAllowsMcp: false})).toEqual({
            ok: false,
            statusCode: 403,
            statusMessage: "MCP is available on the Max plan. Upgrade to use it.",
            messageKey: "server.errors.mcpPlan",
            revoke: false
        })
        expect(decideSessionAccess({scope: "mcp", audience: "mcp", mcpEnabled: true, planAllowsMcp: false})).toEqual({
            ok: false,
            statusCode: 403,
            statusMessage: "MCP is available on the Max plan. Upgrade to use it.",
            messageKey: "server.errors.mcpPlan",
            revoke: true
        })
        expect(decideSessionAccess({scope: "mcp", audience: "mcp", mcpEnabled: false, planAllowsMcp: false})).toMatchObject({ok: false, statusCode: 403, statusMessage: "MCP access is disabled. Enable it in account preferences.", revoke: true})
        expect(decideSessionAccess({audience: "dashboard", mcpEnabled: true, planAllowsMcp: false})).toEqual({ok: true})
    })

    test("only the Max plan limits include MCP", () => {
        expect(planLimits({plan: "free"}).mcp).toBe(false)
        expect(planLimits({plan: "plus", creemSubscriptionStatus: "active"}).mcp).toBe(false)
        expect(planLimits({plan: "max", creemSubscriptionStatus: "active"}).mcp).toBe(true)
    })

    test("only the family owner passes assertFamilyOwner", () => {
        const context = (ownerUserId: string, userId: string) => ({user: {_id: userId}, family: {ownerUserId}}) as Parameters<typeof assertFamilyOwner>[0]
        expect(() => assertFamilyOwner(context("owner", "owner"))).not.toThrow()
        let error: {statusCode?: number; statusMessage?: string} | undefined
        try {
            assertFamilyOwner(context("owner", "member"))
        } catch (thrown) {
            error = thrown as {statusCode?: number; statusMessage?: string}
        }
        expect(error?.statusCode).toBe(403)
        expect(error?.statusMessage).toBe("Only the family owner can do this")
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

    test("devices resolve within a named child or across the whole family", () => {
        const children = [
            {id: "joe", name: "Joe", devices: [{id: "d1", name: "Pixel"}]},
            {id: "jane", name: "Jane", devices: [{id: "d2", name: "Jane's tablet"}]}
        ]
        expect(resolveFamilyDevice(children, "tablet")).toEqual({childId: "jane", deviceId: "d2"})
        expect(resolveFamilyDevice(children, "tablet", "jane")).toEqual({childId: "jane", deviceId: "d2"})
        expect(resolveFamilyDevice(children, "Pixel")).toEqual({childId: "joe", deviceId: "d1"})
        expect(() => resolveFamilyDevice(children, "Pixel", "jane")).toThrow(/No device named/)
        expect(() => resolveFamilyDevice(children, "Pixel", "sam")).toThrow(/No child named/)
        const ambiguous = [
            {id: "joe", name: "Joe", devices: [{id: "d1", name: "Tablet"}]},
            {id: "jane", name: "Jane", devices: [{id: "d2", name: "Tablet"}]}
        ]
        expect(() => resolveFamilyDevice(ambiguous, "tablet")).toThrow(/more than one device/)
        expect(resolveFamilyDevice(ambiguous, "tablet", "jane")).toEqual({childId: "jane", deviceId: "d2"})
    })

    test("an exact raw device name wins over longer names, labels disambiguate the rest", () => {
        const children = [
            {id: "jane", name: "Jane", devices: [{id: "d1", name: "Pixel"}]},
            {id: "joe", name: "Joe", devices: [{id: "d2", name: "Pixel 2"}]}
        ]
        expect(resolveFamilyDevice(children, "Pixel")).toEqual({childId: "jane", deviceId: "d1"})
        const duplicate = [
            {id: "jane", name: "Jane", devices: [{id: "d3", name: "Tablet"}]},
            {id: "joe", name: "Joe", devices: [{id: "d4", name: "Tablet"}]}
        ]
        expect(() => resolveFamilyDevice(duplicate, "tablet")).toThrow(/Tablet \(Jane\), Tablet \(Joe\)/)
        expect(resolveFamilyDevice(duplicate, "Tablet (Joe)")).toEqual({childId: "joe", deviceId: "d4"})
        expect(resolveFamilyDevice(duplicate, "tablet", "joe")).toEqual({childId: "joe", deviceId: "d4"})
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
        expect([...appUsageLookupColumns]).toEqual(["child_id", "app_id", "date"])
    })
})

describe("MCP protocol", () => {
    test("lists every tool a Max parent can call", async () => {
        const response = await handleMcpMessage({jsonrpc: "2.0", id: 1, method: "tools/list"}, tools, async () => "")
        expect(response && "result" in response ? (response.result as {tools: {name: string}[]}).tools.map((tool) => tool.name) : []).toEqual([
            "get_screen_time",
            "get_app_usage",
            "block_app",
            "allow_all_apps",
            "get_family",
            "update_family",
            "invite_parent",
            "cancel_invite",
            "remove_parent",
            "list_children",
            "get_child",
            "create_child",
            "update_child",
            "delete_child",
            "update_child_config",
            "grant_extra_time",
            "get_timeline",
            "list_notifications",
            "mark_notifications_read",
            "list_time_requests",
            "approve_time_request",
            "deny_time_request",
            "list_devices",
            "get_device",
            "add_device",
            "update_device",
            "delete_device",
            "new_pairing_code",
            "locate_device",
            "create_deactivation_code",
            "reactivate_device",
            "get_checkout_link",
            "get_billing_portal_link"
        ])
    })

    test("every tool has a valid input schema, no duplicates and a matching handler", () => {
        const names = tools.map((tool) => tool.name)
        expect(new Set(names).size).toBe(names.length)
        for (const tool of tools) {
            expect(tool.inputSchema.type).toBe("object")
            const properties = (tool.inputSchema.properties ?? {}) as Record<string, unknown>
            for (const key of (tool.inputSchema.required ?? []) as string[]) {
                expect(properties, `${tool.name} requires ${key}`).toHaveProperty(key)
            }
            expect(toolCalls[tool.name], `${tool.name} has a handler`).toBeDefined()
        }
        expect(Object.keys(toolCalls).sort()).toEqual([...names].sort())
    })

    test("tool argument schemas report the failing field path", () => {
        expect(toolCalls.add_device!.schema.safeParse({child: "Joe", name: "PC", platform: "windows"}).success).toBe(true)
        expect(toolCalls.add_device!.schema.safeParse({child: "Joe", name: "PC", platform: ""}).success).toBe(false)
        expect(toolCalls.add_device!.schema.safeParse({child: "Joe", name: "PC", platform: "macos"}).success).toBe(false)
        const bad = toolCalls.update_child_config!.schema.safeParse({child: "Joe", config: {system: {settingsBlocked: "yes"}}})
        expect(bad.success).toBe(false)
        expect(bad.error?.issues[0]?.path.join(".")).toBe("config.system.settingsBlocked")
        expect(toolCalls.update_child_config!.schema.safeParse({child: "Joe", config: {apps: [{appId: "com.whatsapp", policy: "allow_always"}]}}).success).toBe(true)
        expect(toolCalls.get_screen_time!.schema.safeParse({}).success).toBe(false)
    })

    test("client errors become tool errors while server failures stay internal", () => {
        expect(asMcpToolError({statusCode: 404, statusMessage: "Child not found"})).toBeInstanceOf(McpToolError)
        expect(asMcpToolError({statusCode: 404, statusMessage: "Child not found"})?.message).toBe("Child not found")
        expect(asMcpToolError({statusCode: 409, statusMessage: "This request was already approved"})).toBeInstanceOf(McpToolError)
        expect(asMcpToolError(new McpToolError("plain"))?.message).toBe("plain")
        expect(asMcpToolError({statusCode: 500, statusMessage: "D1_ERROR"})).toBeNull()
        expect(asMcpToolError(new Error("boom"))).toBeNull()
        expect(asMcpToolError(undefined)).toBeNull()
    })

    test("callMcpTool turns bad arguments into tool errors with the field path", async () => {
        const context = {user: {_id: "u1"}, family: {}} as never
        await expect(callMcpTool({} as never, context, "no_such_tool", {})).rejects.toBeInstanceOf(McpToolError)
        await expect(callMcpTool({} as never, context, "get_screen_time", {})).rejects.toThrow(/child/)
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
            throw new Error("D1_ERROR: connection refused at 10.0.0.8")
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
