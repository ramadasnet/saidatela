// AI recommendations: opt-in, Max plan and weekly schedule enforcement, inactivity, sanitization and one-click apply.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"
import type {H3Event} from "h3"
import {createId} from "../server/data/ids"
import {getAiRecommendation, getFamily, insertChild, insertDevice, insertEvents, insertFamily, insertUsageDay, insertUser, listNotifications, setAiAdvice, updateFamily, upsertAppUsage} from "../server/data/records"
import {closeDatabase, execute} from "../server/data/sql"
import {defaultChildConfig} from "../shared/screen-time"
import type {ChildDocument, Doc, FamilyDocument, UserDocument} from "../shared/types/domain"

;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string; message?: string}) => Object.assign(new Error(options.message ?? options.statusMessage), options)

const {actionToConfigPatch, applyRecommendationAction, generateChildRecommendation, listFamilyRecommendations, parseRecommendationResponse, requestChatCompletion} = await import("../server/domain/ai/recommendations")
const {applyConfigPatch} = await import("../server/domain/children/config")
const {updateFamilyDetails} = await import("../server/domain/family/manage")
const {generateWeeklyAdvice} = await import("../server/domain/jobs/ai-advice")
const {getSettings, resetSettings} = await import("../server/utils/settings")

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-ai-"))
const previousAppEnv = process.env.APP_ENV

const mockEvent = {waitUntil: () => undefined} as unknown as H3Event

function makeResponse(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), {status, headers: {"Content-Type": "application/json"}})
}

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SDT_database_sqlite_path = path.join(dir, "test.sqlite")
    process.env.SDT_database_d1_accountId = ""
    process.env.SDT_database_d1_databaseId = ""
    process.env.SDT_database_d1_apiToken = ""
    process.env.SDT_promo_endsAt = ""
    process.env.SDT_ai_provider_apiKey = "test-openrouter-key"
    process.env.SDT_ai_provider_baseUrl = "https://openrouter.ai/api/v1"
    process.env.SDT_ai_provider_model = "google/gemini-2.5-flash"
    process.env.SDT_ai_advice_lookbackDays = "7"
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
    delete process.env.SDT_ai_provider_apiKey
    delete process.env.SDT_ai_provider_baseUrl
    delete process.env.SDT_ai_provider_model
    delete process.env.SDT_ai_advice_lookbackDays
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
        ...(subscriptionStatus ? {stripeSubscriptionStatus: subscriptionStatus} : {}),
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
    // Fake provider answering with one suggested change, counting the calls.
    function adviceProvider() {
        const provider = {
            calls: 0,
            fetch: async () => {
                provider.calls++
                const actions = [{title: "Block app store", reason: "Prevent installs", change: {type: "set_system_policy", storeBlocked: true}}]
                return makeResponse({choices: [{message: {content: JSON.stringify({summary: "Review.", insights: [], actions})}}]})
            }
        }
        return provider
    }

    test("generates once per week from Monday 6AM in the family timezone, only for opted-in Max families", async () => {
        const provider = adviceProvider()
        const {context, child} = await seedFamilyAndChild("max", "active", 10)
        const ageless = await seedFamilyAndChild("max", "active")
        const plus = await seedFamilyAndChild("plus", "active", 10)
        const familyId = context.family._id
        await updateFamily(familyId, {timezone: "America/Sao_Paulo"})

        // Off by default, even on Max.
        await generateWeeklyAdvice(new Date("2026-11-09T09:00:00Z"), provider.fetch)
        expect(provider.calls).toBe(0)

        await updateFamilyDetails(context, {timezone: "America/Sao_Paulo", aiAdvice: true})
        await setAiAdvice(ageless.context.family._id, true, new Date())
        await setAiAdvice(plus.context.family._id, true, new Date())

        // Sunday, then Monday 5:59 local (UTC-3): too early.
        await generateWeeklyAdvice(new Date("2026-11-08T12:00:00Z"), provider.fetch)
        await generateWeeklyAdvice(new Date("2026-11-09T08:59:00Z"), provider.fetch)
        expect(provider.calls).toBe(0)
        expect(await generateWeeklyAdvice(new Date("2026-11-09T09:00:00Z"), provider.fetch)).toBe(1)
        // Later runs of the same Monday and the rest of the week do nothing.
        await generateWeeklyAdvice(new Date("2026-11-09T10:00:00Z"), provider.fetch)
        await generateWeeklyAdvice(new Date("2026-11-10T09:00:00Z"), provider.fetch)
        expect(provider.calls).toBe(1)
        expect((await getAiRecommendation(child._id))?.actions.length).toBe(1)
        expect(await generateWeeklyAdvice(new Date("2026-11-16T09:00:00Z"), provider.fetch)).toBe(1)

        // The job turned the toggle off for the plan that does not include it.
        expect((await getFamily(plus.context.family._id))?.aiAdviceEnabled).toBeUndefined()
        expect(await getAiRecommendation(ageless.child._id)).toBeNull()

        // Nothing is listed once the plan is lost, and turning it off deletes the advice.
        expect((await listFamilyRecommendations((await getFamily(familyId))!)).length).toBe(1)
        expect(await listFamilyRecommendations({...(await getFamily(familyId))!, stripeSubscriptionStatus: "canceled"})).toEqual([])
        await updateFamilyDetails(context, {aiAdvice: false})
        expect(await getAiRecommendation(child._id)).toBeNull()
        await setAiAdvice(ageless.context.family._id, false, new Date())
    })

    test("a failed child is retried by the next run of the same day", async () => {
        const {context} = await seedFamilyAndChild("max", "active", 10)
        await setAiAdvice(context.family._id, true, new Date())
        const provider = adviceProvider()
        await expect(generateWeeklyAdvice(new Date("2026-11-09T06:00:00Z"), async () => makeResponse({}, 500))).rejects.toThrow()
        expect(await generateWeeklyAdvice(new Date("2026-11-09T07:00:00Z"), provider.fetch)).toBe(1)
        await setAiAdvice(context.family._id, false, new Date())
    })

    test("generates weekly advice for children under 1 (age 0) with a birthday set", async () => {
        const {context, child} = await seedFamilyAndChild("max", "active")
        await execute(`UPDATE children SET birth_year = ?, birth_month = ? WHERE id = ?`, [2026, 6, child._id])
        await setAiAdvice(context.family._id, true, new Date())
        const provider = adviceProvider()
        expect(await generateWeeklyAdvice(new Date("2026-11-09T06:00:00Z"), provider.fetch)).toBe(1)
        expect((await getAiRecommendation(child._id))?.childAge).toBe(0)
        await setAiAdvice(context.family._id, false, new Date())
    })

    test("advice is never kept after opting out, even mid-request or when the opt-out is retried", async () => {
        const {context, child} = await seedFamilyAndChild("max", "active", 10)
        const familyId = context.family._id
        const provider = adviceProvider()
        await updateFamilyDetails(context, {aiAdvice: true})

        // The parent opts out while the provider request is running.
        await generateWeeklyAdvice(new Date("2026-11-09T06:00:00Z"), async () => {
            await updateFamilyDetails(context, {aiAdvice: false})
            return provider.fetch()
        })
        expect(provider.calls).toBe(1)
        expect(await getAiRecommendation(child._id)).toBeNull()

        // A row left behind by a failed delete is removed when the opt-out is sent again.
        await setAiAdvice(familyId, true, new Date())
        await generateWeeklyAdvice(new Date("2026-11-09T06:00:00Z"), provider.fetch)
        await execute(`UPDATE families SET ai_advice_enabled = 0 WHERE id = ?`, [familyId])
        expect(await getAiRecommendation(child._id)).not.toBeNull()
        await updateFamilyDetails({...context, family: (await getFamily(familyId))!}, {aiAdvice: false})
        expect(await getAiRecommendation(child._id)).toBeNull()
    })

    test("only Max families can turn the advice on", async () => {
        const {context} = await seedFamilyAndChild("plus", "active", 10)
        await expect(updateFamilyDetails(context, {name: "Renamed", aiAdvice: true})).rejects.toMatchObject({statusCode: 403})
        expect((await getFamily(context.family._id))?.name).toBe("Test Family")
    })

    test("turns off after 8 weeks without applying an advice, and applying one restarts the period", async () => {
        const {context, child} = await seedFamilyAndChild("max", "active", 10)
        const familyId = context.family._id
        await updateFamilyDetails(context, {aiAdvice: true})
        const provider = adviceProvider()
        const monday = (week: number) => new Date(Date.parse("2026-11-09T06:00:00Z") + week * 7 * 24 * 60 * 60 * 1000)

        // Saving the unchanged toggle does not count as acting on the advice.
        await generateWeeklyAdvice(monday(0), provider.fetch)
        await updateFamilyDetails({...context, family: (await getFamily(familyId))!}, {aiAdvice: true})
        expect((await getFamily(familyId))?.aiAdvicePendingSince).toEqual(monday(0))

        // Acting in week 5 restarts the period with the advice of week 6.
        for (let week = 1; week <= 5; week++) {
            await generateWeeklyAdvice(monday(week), provider.fetch)
        }
        const action = (await getAiRecommendation(child._id))!.actions[0]!
        await applyRecommendationAction(mockEvent, context, child, action.id)
        expect((await getFamily(familyId))?.aiAdvicePendingSince).toBeUndefined()

        for (let week = 6; week <= 13; week++) {
            await generateWeeklyAdvice(monday(week), provider.fetch)
        }
        expect((await getFamily(familyId))?.aiAdviceEnabled).toBe(true)
        expect(provider.calls).toBe(14)

        await generateWeeklyAdvice(monday(14), provider.fetch)
        expect(provider.calls).toBe(14)
        expect((await getFamily(familyId))?.aiAdviceEnabled).toBeUndefined()
        expect(await getAiRecommendation(child._id)).toBeNull()
        expect((await listNotifications(familyId, 10)).map((entry) => entry.type)).toEqual(["ai_advice_disabled"])
    })

    test("builds the prompt from the child's data, without locations", async () => {
        const {context, child} = await seedFamilyAndChild("max", "active", 10)
        let lastUserPrompt = ""
        const fakeFetch = async (_url: string, init?: RequestInit) => {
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

        const generated = await generateChildRecommendation(context.family, child, 10, {locale: "en", now: new Date("2026-11-10T12:00:00Z"), fetchImpl: fakeFetch})
        expect(generated.actions.length).toBe(2)

        // Prompt includes age, screen time, installed/blocked/always-allowed apps, and important events only (no location).
        const promptData = JSON.parse(lastUserPrompt)
        expect(promptData.childAge).toBe(10)
        expect(promptData.lookbackDays).toBe(7)
        expect(promptData.eventLookbackDays).toBe(7)
        expect(promptData.blockedApps).toEqual([{appId: "com.blocked.game", name: "Blocked Game"}])
        expect(promptData.alwaysAllowedApps).toEqual([{appId: "com.duolingo", name: "Duolingo"}])
        expect(promptData.installedApps.some((app: {appId: string}) => app.appId === "com.zhiliaoapp.musically")).toBe(true)
        expect(promptData.importantTimelineEvents.map((e: {type: string}) => e.type)).toEqual(["vpn_connected"])
        expect(lastUserPrompt).not.toContain("123 Secret St")
    })

    test("tells the model when timeline events cover fewer days than usage", async () => {
        const {context, child} = await seedFamilyAndChild("max", "active", 10)
        let lastUserPrompt = ""
        const fakeFetch = async (_url: string, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body ?? "{}")) as {messages: {role: string; content: string}[]}
            lastUserPrompt = body.messages[1]?.content ?? ""
            return makeResponse({choices: [{message: {content: JSON.stringify({summary: "All good.", insights: [], actions: []})}}]})
        }

        process.env.SDT_ai_advice_lookbackDays = "14"
        resetSettings()
        try {
            await generateChildRecommendation({...context.family, timelineRetentionDays: 7}, child, 10, {locale: "en", now: new Date("2026-11-10T12:00:00Z"), fetchImpl: fakeFetch})
        } finally {
            process.env.SDT_ai_advice_lookbackDays = "7"
            resetSettings()
        }

        const promptData = JSON.parse(lastUserPrompt)
        expect(promptData.lookbackDays).toBe(14)
        expect(promptData.eventLookbackDays).toBe(7)
        expect(promptData.screenTimeSummary.daysObserved).toBe(14)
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
        const {context, child} = await seedFamilyAndChild("max", "active", 9)
        await updateFamilyDetails(context, {aiAdvice: true})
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

        const {actions} = await generateChildRecommendation(context.family, child, 9, {locale: "en", now: new Date(), fetchImpl: fakeFetch})
        const [limitId, blockId, storeId] = actions.map((action) => action.id) as [string, string, string]

        const applied1 = await applyRecommendationAction(mockEvent, context, child, limitId)
        expect(applied1.child.config.dailyLimitMinutes.mon).toBe(60)
        expect(applied1.child.config.dailyLimitMinutes.sat).toBe(120)
        expect(applied1.recommendation.actions[0]?.appliedAt).toBeTruthy()

        const applied2 = await applyRecommendationAction(mockEvent, context, child, blockId)
        expect(applied2.child.config.apps.some((entry) => entry.appId === "com.zhiliaoapp.musically" && entry.policy === "block")).toBe(true)
        // Preserves existing policies.
        expect(applied2.child.config.apps.some((entry) => entry.appId === "com.duolingo" && entry.policy === "allow_always")).toBe(true)

        const applied3 = await applyRecommendationAction(mockEvent, context, child, storeId)
        expect(applied3.child.config.system.storeBlocked).toBe(true)

        // Calling apply a second time is idempotent.
        const repeat = await applyRecommendationAction(mockEvent, context, child, limitId)
        expect(repeat.recommendation.actions[0]?.appliedAt).toBe(applied1.recommendation.actions[0]?.appliedAt)

        // Advice replaced by a newer one can no longer be applied, nor can any advice off the Max plan.
        await generateChildRecommendation(context.family, child, 9, {locale: "en", now: new Date(), fetchImpl: fakeFetch})
        await expect(applyRecommendationAction(mockEvent, context, child, limitId)).rejects.toMatchObject({statusCode: 404})
        const lapsed = {...context, family: {...context.family, stripeSubscriptionStatus: "canceled"}}
        await expect(applyRecommendationAction(mockEvent, lapsed, child, limitId)).rejects.toMatchObject({statusCode: 403})
        await setAiAdvice(context.family._id, false, new Date())
    })

    test("actionToConfigPatch handles allowed hours, schedules and bonuses cleanly", () => {
        const base = defaultChildConfig(120, {start: "08:00", end: "21:00"})
        const hours = actionToConfigPatch(base, {type: "set_allowed_hours", days: ["sun", "mon"], window: {start: "08:00", end: "20:00"}})
        expect(hours.windows?.mon).toEqual({start: "08:00", end: "20:00"})
        expect(hours.windows?.sat).toEqual({start: "08:00", end: "21:00"})

        const sched = actionToConfigPatch(base, {type: "add_schedule", name: "Study", days: ["mon", "tue"], start: "15:00", end: "17:00", action: "block_all", apps: []})
        expect(sched.schedules?.length).toBe(1)
        // A retry with the schedule already saved does not add it again.
        const saved = applyConfigPatch(base, sched)
        expect(actionToConfigPatch(saved, {type: "add_schedule", name: "Study", days: ["mon", "tue"], start: "15:00", end: "17:00", action: "block_all", apps: []}).schedules).toEqual(saved.schedules)

        const bonuses = actionToConfigPatch(base, {type: "set_bonuses", bonuses: {count: 3, period: "week", minutes: 15, maxPerDay: 1}})
        expect(bonuses.bonuses).toEqual({count: 3, period: "week", minutes: 15, maxPerDay: 1})
        // The guardians' choice about time requests survives an AI bonus change.
        const noRequests = {...base, bonuses: {count: 5, period: "month" as const, minutes: 30, maxPerDay: 2, timeRequests: false}}
        expect(actionToConfigPatch(noRequests, {type: "set_bonuses", bonuses: {count: 3, period: "week", minutes: 15, maxPerDay: 1}}).bonuses?.timeRequests).toBe(false)
    })

    test("works with any OpenAI-compatible provider and retries without response_format on 400", async () => {
        const previousBaseUrl = getSettings().ai.provider.baseUrl
        getSettings().ai.provider.baseUrl = "https://api.example-llm.test/v1/"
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
            getSettings().ai.provider.baseUrl = previousBaseUrl
        }
    })
})
