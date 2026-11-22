// AI recommendations: cache enforcement (24h paid / 7d free), mandatory age, sanitization and one-click apply.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"
import type {H3Event} from "h3"
import {createId} from "../server/data/ids"
import {getChild, insertChild, insertDevice, insertEvents, insertFamily, insertUsageDay, insertUser, upsertAppUsage} from "../server/data/records"
import {closeDatabase} from "../server/data/sql"
import {defaultChildConfig} from "../shared/screen-time"
import type {ChildDocument, Doc, FamilyDocument, UserDocument} from "../shared/types/domain"

;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string; message?: string}) => Object.assign(new Error(options.message ?? options.statusMessage), options)

const {actionToConfigPatch, applyRecommendationAction, cacheHoursForFamily, getChildRecommendationState, parseRecommendationResponse, requestChatCompletion, triggerChildRecommendation} = await import("../server/domain/ai/recommendations")
const {getSettings, resetSettings} = await import("../server/utils/settings")

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-ai-"))
const previousAppEnv = process.env.APP_ENV

const mockEvent = {waitUntil: () => undefined} as unknown as H3Event

function makeResponse(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), {status, headers: {"Content-Type": "application/json"}})
}

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SDT_database_localPath = path.join(dir, "test.sqlite")
    process.env.SDT_database_accountId = ""
    process.env.SDT_database_databaseId = ""
    process.env.SDT_database_apiToken = ""
    process.env.SDT_promo_endsAt = ""
    process.env.SDT_ai_apiKey = "test-openrouter-key"
    process.env.SDT_ai_baseUrl = "https://openrouter.ai/api/v1"
    process.env.SDT_ai_model = "google/gemini-2.5-flash"
    process.env.SDT_ai_lookbackDays = "7"
    resetSettings()
    await closeDatabase()
})

afterAll(async () => {
    await closeDatabase()
    if (previousAppEnv === undefined) {
        delete process.env.APP_ENV
    } else {
        process.env.APP_ENV = previousAppEnv
    }
    delete process.env.SDT_promo_endsAt
    delete process.env.SDT_ai_apiKey
    delete process.env.SDT_ai_baseUrl
    delete process.env.SDT_ai_model
    delete process.env.SDT_ai_lookbackDays
    resetSettings()
    rmSync(dir, {recursive: true, force: true})
})

async function seedFamilyAndChild(plan: "free" | "plus" | "max", subscriptionStatus?: string, age?: number) {
    const now = new Date("2026-11-10T12:00:00Z")
    const userId = createId()
    const familyId = createId()
    const childId = createId()
    const deviceId = createId()

    const user: Doc<UserDocument> = {
        _id: userId,
        email: `${userId}@example.com`,
        displayName: "Alex",
        familyId,
        providers: [],
        createdAt: now,
        updatedAt: now
    }
    const family: Doc<FamilyDocument> = {
        _id: familyId,
        name: "Test Family",
        ownerUserId: userId,
        timezone: "UTC",
        plan,
        ...(subscriptionStatus ? {creemSubscriptionStatus: subscriptionStatus} : {}),
        createdAt: now,
        updatedAt: now
    }
    const baseConfig = defaultChildConfig(120, {start: "08:00", end: "21:00"})
    baseConfig.apps = [
        {appId: "com.blocked.game", policy: "block"},
        {appId: "com.duolingo", policy: "allow_always"}
    ]
    const child: Doc<ChildDocument> = {
        _id: childId,
        familyId,
        name: "Lucas",
        ...(age !== undefined ? {age} : {}),
        color: "#2f5bea",
        config: baseConfig,
        createdAt: now,
        updatedAt: now
    }

    await insertUser(user)
    await insertFamily(family)
    await insertChild(child)
    await insertDevice({
        _id: deviceId,
        familyId,
        childId,
        name: "Lucas Phone",
        platform: "android",
        status: "active",
        protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
        apps: [
            {appId: "com.zhiliaoapp.musically", name: "TikTok"},
            {appId: "com.duolingo", name: "Duolingo"},
            {appId: "com.blocked.game", name: "Blocked Game"}
        ],
        createdAt: now,
        updatedAt: now
    })
    await insertUsageDay({
        _id: createId(),
        familyId,
        childId,
        date: "2026-11-10",
        devices: {[deviceId]: 7200},
        extraMinutes: 30,
        updatedAt: now
    })
    await upsertAppUsage(familyId, childId, deviceId, "2026-11-10", [{appId: "com.zhiliaoapp.musically", usedSeconds: 5400}], now)
    await insertEvents([
        {_id: createId(), familyId, childId, deviceId, type: "vpn_connected", data: {name: "FreeVPN"}, at: new Date("2026-11-09T18:00:00Z"), createdAt: now},
        {_id: createId(), familyId, childId, deviceId, type: "location_updated", data: {address: "123 Secret St"}, at: new Date("2026-11-09T19:00:00Z"), createdAt: now}
    ])

    return {context: {user, family, session: {_id: "s", userId, tokenHash: "h", createdAt: now, expiresAt: now}}, child, deviceId}
}

describe("AI recommendations", () => {
    test("cache durations are 24h for paid accounts and 168h (1 week) for free accounts", () => {
        expect(cacheHoursForFamily({plan: "free"})).toBe(168)
        expect(cacheHoursForFamily({plan: "plus", creemSubscriptionStatus: "active"})).toBe(24)
        expect(cacheHoursForFamily({plan: "max", creemSubscriptionStatus: "active"})).toBe(24)
    })

    test("requires child age before generating recommendations", async () => {
        const {context, child} = await seedFamilyAndChild("plus", "active")
        let caught: {statusCode?: number} | undefined
        try {
            await triggerChildRecommendation(context, child)
        } catch (error) {
            caught = error as {statusCode?: number}
        }
        expect(caught?.statusCode).toBe(400)
    })

    test("caches results for 24h on paid plans and avoids duplicate LLM calls", async () => {
        const {context, child} = await seedFamilyAndChild("plus", "active")
        let calls = 0
        let lastUserPrompt = ""
        const fakeFetch = async (_url: string, init?: RequestInit) => {
            calls++
            const body = JSON.parse(String(init?.body ?? "{}")) as {messages: {role: string; content: string}[]}
            lastUserPrompt = body.messages[1]?.content ?? ""
            return makeResponse({
                model: "google/gemini-2.5-flash",
                choices: [
                    {
                        message: {
                            content: JSON.stringify({
                                summary: "Screen time is slightly high for a 10-year-old.",
                                insights: ["TikTok accounted for most usage.", "A VPN connection was detected."],
                                actions: [
                                    {
                                        title: "Reduce weekday limit to 90 minutes",
                                        reason: "Helps balance school nights.",
                                        change: {type: "set_daily_limits", days: ["mon", "tue", "wed", "thu", "fri"], limitMinutes: 90}
                                    },
                                    {
                                        title: "Block TikTok",
                                        reason: "High short-form video usage for age 10.",
                                        change: {type: "set_app_policy", appId: "com.zhiliaoapp.musically", policy: "block"}
                                    }
                                ]
                            })
                        }
                    }
                ]
            })
        }

        const t0 = new Date("2026-11-10T12:00:00Z")
        // Initial read never triggers the LLM.
        const initial = await getChildRecommendationState(context.family, child._id, t0)
        expect(initial.recommendation).toBeNull()
        expect(calls).toBe(0)

        // First manual trigger calls the LLM and persists the child's age.
        const first = await triggerChildRecommendation(context, child, 10, {locale: "en", now: t0, fetchImpl: fakeFetch})
        expect(calls).toBe(1)
        expect(first.recommendation?.cached).toBe(false)
        expect(first.canRefresh).toBe(false)
        expect(first.recommendation?.actions.length).toBe(2)
        expect((await getChild(child._id))?.age).toBe(10)

        // Prompt includes age, screen time, installed/blocked/always-allowed apps, and important events only (no location).
        const promptData = JSON.parse(lastUserPrompt)
        expect(promptData.childAge).toBe(10)
        expect(promptData.blockedApps).toEqual([{appId: "com.blocked.game", name: "Blocked Game"}])
        expect(promptData.alwaysAllowedApps).toEqual([{appId: "com.duolingo", name: "Duolingo"}])
        expect(promptData.installedApps.some((app: {appId: string}) => app.appId === "com.zhiliaoapp.musically")).toBe(true)
        expect(promptData.importantTimelineEvents.map((e: {type: string}) => e.type)).toEqual(["vpn_connected"])
        expect(lastUserPrompt).not.toContain("123 Secret St")

        // Second trigger 12 hours later returns the cache without calling the LLM.
        const t12h = new Date(t0.getTime() + 12 * 60 * 60 * 1000)
        const second = await triggerChildRecommendation(context, child, 10, {locale: "en", now: t12h, fetchImpl: fakeFetch})
        expect(calls).toBe(1)
        expect(second.recommendation?.cached).toBe(true)

        // Trigger after 24 hours calls the LLM again.
        const t25h = new Date(t0.getTime() + 25 * 60 * 60 * 1000)
        const third = await triggerChildRecommendation(context, child, 10, {locale: "en", now: t25h, fetchImpl: fakeFetch})
        expect(calls).toBe(2)
        expect(third.recommendation?.cached).toBe(false)
    })

    test("caches results for 1 week on free plans", async () => {
        const {context, child} = await seedFamilyAndChild("free", undefined, 11)
        let calls = 0
        const fakeFetch = async () => {
            calls++
            return makeResponse({
                choices: [{message: {content: JSON.stringify({summary: "Looks good.", insights: [], actions: []})}}]
            })
        }

        const t0 = new Date("2026-11-10T12:00:00Z")
        await triggerChildRecommendation(context, child, undefined, {now: t0, fetchImpl: fakeFetch})
        expect(calls).toBe(1)

        // Still cached after 3 days on Free plan.
        const t3d = new Date(t0.getTime() + 3 * 24 * 60 * 60 * 1000)
        const cached = await triggerChildRecommendation(context, child, undefined, {now: t3d, fetchImpl: fakeFetch})
        expect(calls).toBe(1)
        expect(cached.recommendation?.cached).toBe(true)

        // Refreshes after 7 days.
        const t8d = new Date(t0.getTime() + 8 * 24 * 60 * 60 * 1000)
        const fresh = await triggerChildRecommendation(context, child, undefined, {now: t8d, fetchImpl: fakeFetch})
        expect(calls).toBe(2)
        expect(fresh.recommendation?.cached).toBe(false)
    })

    test("sanitizes model output: filters hallucinated apps, resolves names and enforces schedule plan limits", () => {
        const raw = [
            "```json",
            JSON.stringify({
                summary: "Review your app rules.",
                insights: ["One insight"],
                actions: [
                    {title: "Block fake app", reason: "Hallucinated", change: {type: "set_app_policy", appId: "com.fake.nonexistent", policy: "block"}},
                    {title: "Block by name", reason: "Matches TikTok", change: {type: "set_app_policy", appId: "TikTok", policy: "block"}},
                    {title: "Add homework schedule", reason: "Focus", change: {type: "add_schedule", name: "Homework", days: ["mon"], start: "16:00", end: "18:00", action: "block_all", apps: []}}
                ]
            }),
            "```"
        ].join("\n")

        const known = [{appId: "com.zhiliaoapp.musically", name: "TikTok"}]
        const freeParsed = parseRecommendationResponse(raw, known, false)
        expect(freeParsed.actions.length).toBe(1)
        expect(freeParsed.actions[0]!.change).toEqual({type: "set_app_policy", appId: "com.zhiliaoapp.musically", appName: "TikTok", policy: "block"})

        const paidParsed = parseRecommendationResponse(raw, known, true)
        expect(paidParsed.actions.length).toBe(2)
        expect(paidParsed.actions[1]!.change.type).toBe("add_schedule")
    })

    test("applies one-click actions to child config and marks them applied idempotently", async () => {
        const {context, child} = await seedFamilyAndChild("plus", "active", 9)
        const fakeFetch = async () =>
            makeResponse({
                choices: [
                    {
                        message: {
                            content: JSON.stringify({
                                summary: "Tighten weekday limits and block TikTok.",
                                insights: ["High evening usage."],
                                actions: [
                                    {title: "Reduce weekday limit", reason: "School nights", change: {type: "set_daily_limits", days: ["mon", "tue", "wed", "thu", "fri"], limitMinutes: 60}},
                                    {title: "Block TikTok", reason: "Too young", change: {type: "set_app_policy", appId: "com.zhiliaoapp.musically", policy: "block"}},
                                    {title: "Block app store", reason: "Prevent installs", change: {type: "set_system_policy", storeBlocked: true}}
                                ]
                            })
                        }
                    }
                ]
            })

        await triggerChildRecommendation(context, child, 9, {fetchImpl: fakeFetch})

        const applied1 = await applyRecommendationAction(mockEvent, context, child, "act_1")
        expect(applied1.child.config.dailyLimitMinutes.mon).toBe(60)
        expect(applied1.child.config.dailyLimitMinutes.sat).toBe(120)
        expect(applied1.state.recommendation?.actions[0]?.appliedAt).toBeTruthy()

        const applied2 = await applyRecommendationAction(mockEvent, context, child, "act_2")
        expect(applied2.child.config.apps.some((entry) => entry.appId === "com.zhiliaoapp.musically" && entry.policy === "block")).toBe(true)
        // Preserves existing policies.
        expect(applied2.child.config.apps.some((entry) => entry.appId === "com.duolingo" && entry.policy === "allow_always")).toBe(true)

        const applied3 = await applyRecommendationAction(mockEvent, context, child, "act_3")
        expect(applied3.child.config.system.storeBlocked).toBe(true)

        // Calling apply a second time is idempotent.
        const repeat = await applyRecommendationAction(mockEvent, context, child, "act_1")
        expect(repeat.state.recommendation?.actions[0]?.appliedAt).toBe(applied1.state.recommendation?.actions[0]?.appliedAt)
    })

    test("actionToConfigPatch handles allowed hours, schedules and bonuses cleanly", () => {
        const base = defaultChildConfig(120, {start: "08:00", end: "21:00"})
        const hours = actionToConfigPatch(base, {type: "set_allowed_hours", days: ["sun", "mon"], window: {start: "08:00", end: "20:00"}})
        expect(hours.windows?.mon).toEqual({start: "08:00", end: "20:00"})
        expect(hours.windows?.sat).toEqual({start: "08:00", end: "21:00"})

        const sched = actionToConfigPatch(base, {type: "add_schedule", name: "Study", days: ["mon", "tue"], start: "15:00", end: "17:00", action: "block_all", apps: []})
        expect(sched.schedules?.length).toBe(1)

        const bonuses = actionToConfigPatch(base, {type: "set_bonuses", bonuses: {count: 3, period: "week", minutes: 15, maxPerDay: 1}})
        expect(bonuses.bonuses).toEqual({count: 3, period: "week", minutes: 15, maxPerDay: 1})
    })

    test("works with any OpenAI-compatible provider and retries without response_format on 400", async () => {
        const previousBaseUrl = getSettings().ai.baseUrl
        getSettings().ai.baseUrl = "https://api.example-llm.test/v1/"
        const seenBodies: Record<string, unknown>[] = []
        const seenHeaders: Record<string, string>[] = []
        try {
            const result = await requestChatCompletion([{role: "user", content: "hi"}], async (url, init) => {
                expect(url).toBe("https://api.example-llm.test/v1/chat/completions")
                seenBodies.push(JSON.parse(String(init?.body ?? "{}")))
                seenHeaders.push((init?.headers ?? {}) as Record<string, string>)
                if (seenBodies.length === 1) {
                    return makeResponse({error: "response_format unsupported"}, 400)
                }
                return makeResponse({choices: [{message: {content: '{"summary":"ok","insights":[],"actions":[]}'}}]})
            })
            expect(seenBodies.length).toBe(2)
            expect(seenBodies[0]!.response_format).toEqual({type: "json_object"})
            expect(seenBodies[1]!.response_format).toBeUndefined()
            // Non-OpenRouter providers do not receive OpenRouter-specific headers.
            expect(seenHeaders[0]!["HTTP-Referer"]).toBeUndefined()
            expect(result.provider).toBe("api.example-llm.test")
        } finally {
            getSettings().ai.baseUrl = previousBaseUrl
        }
    })
})
