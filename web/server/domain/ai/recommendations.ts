// Generate, store and apply AI-powered device rule recommendations for a child.
import {isDeepStrictEqual} from "node:util"
import type {H3Event} from "h3"
import {z} from "zod"
import type {Locale} from "~~/shared/i18n"
import {effectiveDay} from "~~/shared/screen-time"
import {addDays, localDate} from "~~/shared/time"
import type {AiRecommendationSummary, ChildSummary} from "~~/shared/types/api"
import type {AiActionChange, AiRecommendationAction, AiRecommendationDocument, ChildConfig, ChildDocument, DeviceDocument, Doc, EventDocument, EventType, FamilyDocument, Weekday} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {clearAiAdvicePending, getAiRecommendation, getChild, listAiRecommendations, listDevicesByChild, listEventsSince, listTopAppUsage, markAiAdvicePending, updateAiRecommendationActions, upsertAiRecommendation} from "../../data/records"
import {serializeByKey} from "../../utils/device-lock"
import {localizedError} from "../../utils/i18n"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import type {AuthContext} from "../auth/session"
import {bonusesSchema, type ChildConfigPatch} from "../children/config"
import {updateChildEntry} from "../children/manage"
import {mergeInstalledApps, serializeChild} from "../children/serialize"
import {assertAiAdvice, assertCustomSchedules, effectiveTimelineRetentionDays, isAiAdviceActive, planLimits} from "../family/entitlement"
import {getUsageRange, totalsOf} from "../usage/usage"

// Timeline events relevant to parental-control advice (omits noisy Wi-Fi and location updates).
export const importantEventTypes = [
    "app_installed",
    "vpn_connected",
    "protection_disabled",
    "protection_enabled",
    "extra_time",
    "device_paired",
    "device_removed",
    "time_requested",
    "time_request_decided",
    "app_blocked",
    "apps_allowed",
    "bonus_used",
    "privacy_mode_changed",
    "permission_removed"
] as const satisfies readonly EventType[]

const maxPromptEvents = 100
const maxPromptInstalledApps = 120
const maxPromptTopUsageApps = 40
const maxActions = 6
const maxInsights = 3

const localeLanguage: Record<Locale, string> = {
    en: "English",
    "pt-BR": "Brazilian Portuguese",
    de: "German"
}

const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const weekdaySchema = z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])
const windowSchema = z
    .object({start: clockSchema, end: clockSchema})
    .refine((value) => value.start !== value.end)
    .nullable()

const rawChangeSchema = z.discriminatedUnion("type", [
    z.object({
        type: z.literal("set_daily_limits"),
        days: z.array(weekdaySchema).min(1),
        limitMinutes: z.number().int().min(0).max(1440).nullable()
    }),
    z.object({
        type: z.literal("set_allowed_hours"),
        days: z.array(weekdaySchema).min(1),
        window: windowSchema
    }),
    z.object({
        type: z.literal("set_app_policy"),
        appId: z.string().trim().min(1).max(200),
        policy: z.enum(["block", "allow_always", "default"])
    }),
    z
        .object({
            type: z.literal("set_system_policy"),
            settingsBlocked: z.boolean().optional(),
            storeBlocked: z.boolean().optional()
        })
        .refine((value) => value.settingsBlocked !== undefined || value.storeBlocked !== undefined),
    z
        .object({
            type: z.literal("add_schedule"),
            name: z.string().trim().min(1).max(60),
            days: z.array(weekdaySchema).min(1),
            start: clockSchema,
            end: clockSchema,
            action: z.enum(["allow_only", "block_all"]),
            apps: z.array(z.string().trim().min(1).max(200)).max(200).default([])
        })
        .refine((value) => value.start !== value.end),
    z.object({
        type: z.literal("set_bonuses"),
        bonuses: bonusesSchema
    })
])

const rawActionSchema = z.object({
    title: z.string().trim().min(1).max(120),
    reason: z.string().trim().min(1).max(400),
    change: rawChangeSchema
})

export interface KnownAppInfo {
    appId: string
    name: string
}

export interface ChatMessage {
    role: "system" | "user"
    content: string
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

// Whether the AI provider credentials and model are configured.
export function isAiConfigured(): boolean {
    const {baseUrl, apiKey, model} = getSettings().ai.provider
    return Boolean(baseUrl && apiKey && model)
}

// Format a stored recommendation for the dashboard API.
function serializeRecommendation(recommendation: Doc<AiRecommendationDocument>): AiRecommendationSummary {
    const {_id, childId, summary, insights, actions, createdAt} = recommendation
    return {id: _id, childId, summary, insights, actions, createdAt: createdAt.toISOString()}
}

// Resolve an app reference from the model against known apps (exact appId, then unique case-insensitive name match).
function resolveKnownApp(candidate: string, knownApps: KnownAppInfo[]): KnownAppInfo | null {
    const exactId = knownApps.find((app) => app.appId === candidate)
    if (exactId) {
        return exactId
    }
    const lower = candidate.toLowerCase()
    const ciId = knownApps.find((app) => app.appId.toLowerCase() === lower)
    if (ciId) {
        return ciId
    }
    const byName = knownApps.filter((app) => app.name.toLowerCase() === lower)
    return byName.length === 1 ? byName[0]! : null
}

// Deduplicate weekdays while preserving canonical order.
function uniqueDays(days: Weekday[]): Weekday[] {
    return [...new Set(days)]
}

// Extract the JSON object from a raw LLM reply, tolerating markdown fences or surrounding prose.
export function extractJsonObject(raw: string): unknown {
    const trimmed = raw.trim()
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
    const candidate = fenced ? fenced[1]!.trim() : trimmed
    try {
        return JSON.parse(candidate)
    } catch {
        const start = candidate.indexOf("{")
        const end = candidate.lastIndexOf("}")
        if (start !== -1 && end > start) {
            return JSON.parse(candidate.slice(start, end + 1))
        }
        throw new Error("No JSON object found in AI response")
    }
}

// Validate and sanitize the structured JSON returned by the AI model.
export function parseRecommendationResponse(raw: string, knownApps: KnownAppInfo[], allowCustomSchedules: boolean): {summary: string; insights: string[]; actions: AiRecommendationAction[]} {
    const parsed = extractJsonObject(raw)
    if (!parsed || typeof parsed !== "object") {
        throw new Error("AI response was not a JSON object")
    }
    const record = parsed as Record<string, unknown>
    const summary = typeof record.summary === "string" ? record.summary.trim() : ""
    if (!summary) {
        throw new Error("AI response is missing a summary")
    }
    const insights = Array.isArray(record.insights)
        ? record.insights
              .filter((item): item is string => typeof item === "string")
              .map((item) => item.trim())
              .filter(Boolean)
              .slice(0, maxInsights)
        : []

    const actions: AiRecommendationAction[] = []
    if (Array.isArray(record.actions)) {
        for (const item of record.actions) {
            if (actions.length >= maxActions) {
                break
            }
            const validated = rawActionSchema.safeParse(item)
            if (!validated.success) {
                logger.warn("Ai.parse", "Dropped invalid action from model output")
                continue
            }
            const {title, reason, change} = validated.data
            let sanitized: AiActionChange | null = null
            if (change.type === "set_daily_limits") {
                sanitized = {type: "set_daily_limits", days: uniqueDays(change.days), limitMinutes: change.limitMinutes}
            } else if (change.type === "set_allowed_hours") {
                sanitized = {type: "set_allowed_hours", days: uniqueDays(change.days), window: change.window}
            } else if (change.type === "set_app_policy") {
                const matched = resolveKnownApp(change.appId, knownApps)
                if (!matched) {
                    logger.warn("Ai.parse", `Dropped action referencing unknown app "${change.appId}"`)
                    continue
                }
                sanitized = {type: "set_app_policy", appId: matched.appId, appName: matched.name, policy: change.policy}
            } else if (change.type === "set_system_policy") {
                sanitized = {
                    type: "set_system_policy",
                    ...(change.settingsBlocked !== undefined ? {settingsBlocked: change.settingsBlocked} : {}),
                    ...(change.storeBlocked !== undefined ? {storeBlocked: change.storeBlocked} : {})
                }
            } else if (change.type === "add_schedule") {
                if (!allowCustomSchedules) {
                    logger.warn("Ai.parse", "Dropped add_schedule action on plan without custom schedules")
                    continue
                }
                const resolvedApps = change.action === "allow_only" ? [...new Set(change.apps.map((app) => resolveKnownApp(app, knownApps)?.appId).filter((id): id is string => Boolean(id)))] : []
                if (change.action === "allow_only" && resolvedApps.length === 0) {
                    logger.warn("Ai.parse", "Dropped allow_only schedule with no valid installed apps")
                    continue
                }
                sanitized = {type: "add_schedule", name: change.name, days: uniqueDays(change.days), start: change.start, end: change.end, action: change.action, apps: resolvedApps}
            } else if (change.type === "set_bonuses") {
                sanitized = {type: "set_bonuses", bonuses: change.bonuses}
            }
            if (sanitized) {
                // Unique across weeks, so a dashboard left open cannot apply a different action of newer advice.
                actions.push({id: createId(), title, reason, change: sanitized})
            }
        }
    }

    return {summary, insights, actions}
}

// Convert one validated recommendation action into a partial ChildConfig patch against the child's current config.
export function actionToConfigPatch(current: ChildConfig, change: AiActionChange): ChildConfigPatch {
    switch (change.type) {
        case "set_daily_limits": {
            const dailyLimitMinutes = {...current.dailyLimitMinutes}
            for (const day of change.days) {
                dailyLimitMinutes[day] = change.limitMinutes
            }
            return {dailyLimitMinutes}
        }
        case "set_allowed_hours": {
            const windows = {...current.windows}
            for (const day of change.days) {
                windows[day] = change.window
            }
            return {windows}
        }
        case "set_app_policy": {
            const apps = current.apps.filter((entry) => entry.appId !== change.appId)
            if (change.policy !== "default") {
                apps.push({appId: change.appId, policy: change.policy})
            }
            return {apps}
        }
        case "set_system_policy":
            return {
                system: {
                    settingsBlocked: change.settingsBlocked ?? current.system.settingsBlocked,
                    storeBlocked: change.storeBlocked ?? current.system.storeBlocked
                }
            }
        case "add_schedule": {
            const {name, days, start, end, action} = change
            const added = {name, days, start, end, action, apps: action === "allow_only" ? change.apps : []}
            // Retrying an apply that failed after saving the config must not add the schedule twice.
            const exists = current.schedules.some(({id: _id, ...schedule}) => isDeepStrictEqual(schedule, added))
            return {schedules: exists ? current.schedules : [...current.schedules, added]}
        }
        case "set_bonuses":
            // The AI never decides about time requests: keep the guardians' choice.
            return {bonuses: change.bonuses && {...change.bonuses, timeRequests: current.bonuses?.timeRequests}}
    }
}

// Format a timeline event into a concise, privacy-safe summary for the LLM prompt.
function summarizeEvent(event: EventDocument, deviceNames: Map<string, string>, timezone: string): Record<string, unknown> {
    const data = event.data ?? {}
    const entry: Record<string, unknown> = {
        date: localDate(event.at, timezone),
        time: event.at.toISOString(),
        type: event.type
    }
    if (event.deviceId && deviceNames.has(event.deviceId)) {
        entry.device = deviceNames.get(event.deviceId)
    }
    switch (event.type) {
        case "app_installed":
        case "app_blocked":
            if (data.name) entry.app = String(data.name)
            if (data.appId) entry.appId = String(data.appId)
            break
        case "vpn_connected":
            if (data.name) entry.vpn = String(data.name)
            break
        case "protection_disabled":
        case "protection_enabled":
            if (data.method) entry.method = String(data.method)
            if (data.reactivateAt) entry.reactivateAt = String(data.reactivateAt)
            break
        case "extra_time":
        case "time_requested":
            if (data.minutes !== undefined) entry.minutes = Number(data.minutes)
            break
        case "time_request_decided":
            if (data.decision) entry.decision = String(data.decision)
            if (data.minutes !== undefined) entry.minutes = Number(data.minutes)
            break
        case "bonus_used":
            if (data.minutes !== undefined) entry.minutes = Number(data.minutes)
            if (data.used !== undefined) entry.used = Number(data.used)
            if (data.count !== undefined) entry.count = Number(data.count)
            if (data.period) entry.period = String(data.period)
            break
        case "device_paired":
            if (data.model) entry.model = String(data.model)
            break
        case "privacy_mode_changed":
            entry.enabled = data.enabled === true
            break
        case "permission_removed":
            if (data.permission) entry.permission = String(data.permission)
            break
        default:
            break
    }
    return entry
}

// Build the system and user messages sent to the OpenAI-compatible chat completions API.
export function buildRecommendationMessages(input: {
    childAge: number
    locale: Locale
    lookbackDays: number
    eventLookbackDays: number
    timezone: string
    canUseCustomSchedules: boolean
    config: ChildConfig
    devices: DeviceDocument[]
    installedApps: {appId: string; name: string; platforms: string[]}[]
    topAppUsage: {appId: string; usedSeconds: number}[]
    usageDays: {date: string; usedMinutes: number; extraMinutes: number; limitMinutes: number | null}[]
    events: EventDocument[]
}): ChatMessage[] {
    const appNames = new Map(input.installedApps.map((app) => [app.appId, app.name]))
    const usageMinutesByApp = new Map(input.topAppUsage.map((entry) => [entry.appId, Math.round(entry.usedSeconds / 60)]))
    const deviceNames = new Map(input.devices.map((device) => [device._id!, device.name]))

    const blockedApps = input.config.apps.filter((entry) => entry.policy === "block").map((entry) => ({appId: entry.appId, name: appNames.get(entry.appId) ?? entry.appId}))
    const alwaysAllowedApps = input.config.apps.filter((entry) => entry.policy === "allow_always").map((entry) => ({appId: entry.appId, name: appNames.get(entry.appId) ?? entry.appId}))

    const installedWithUsage = input.installedApps
        .map((app) => ({
            appId: app.appId,
            name: app.name,
            platforms: app.platforms,
            ...(usageMinutesByApp.has(app.appId) ? {usedMinutes: usageMinutesByApp.get(app.appId)} : {})
        }))
        .sort((a, b) => (b.usedMinutes ?? -1) - (a.usedMinutes ?? -1) || a.name.localeCompare(b.name))
        .slice(0, maxPromptInstalledApps)

    const totalUsedMinutes = input.usageDays.reduce((sum, day) => sum + day.usedMinutes, 0)
    const activeDays = input.usageDays.filter((day) => day.usedMinutes > 0).length
    const averageDailyMinutes = input.usageDays.length ? Math.round(totalUsedMinutes / input.usageDays.length) : 0

    const payload = {
        childAge: input.childAge,
        lookbackDays: input.lookbackDays,
        // Timeline events can cover fewer days than usage when the family keeps a shorter timeline.
        eventLookbackDays: input.eventLookbackDays,
        timezone: input.timezone,
        devices: input.devices.map((device) => ({
            name: device.name,
            platform: device.platform,
            status: device.status,
            protectionActive: device.protection.active,
            missingPermissions: device.lastHeartbeat?.missingPermissions ?? []
        })),
        currentRules: {
            dailyLimitMinutes: input.config.dailyLimitMinutes,
            allowedHours: input.config.windows,
            system: input.config.system,
            nextDnsEnabled: Boolean(input.config.nextDns?.enabled),
            schedules: input.config.schedules.map((schedule) => ({
                name: schedule.name,
                days: schedule.days,
                start: schedule.start,
                end: schedule.end,
                action: schedule.action,
                appsCount: schedule.apps.length
            })),
            bonuses: input.config.bonuses,
            holidayActive: Boolean(input.config.holiday?.enabled)
        },
        screenTimeSummary: {
            daysObserved: input.usageDays.length,
            activeDays,
            totalUsedMinutes,
            averageDailyMinutes,
            dailyBreakdown: input.usageDays
        },
        blockedApps,
        alwaysAllowedApps,
        installedApps: installedWithUsage,
        importantTimelineEvents: input.events.map((event) => summarizeEvent(event, deviceNames, input.timezone))
    }

    const actionTypes = [
        '- {"type":"set_daily_limits","days":["mon","tue","wed","thu","fri"],"limitMinutes":90} (limitMinutes: integer 0-1440 or null for unlimited)',
        '- {"type":"set_allowed_hours","days":["sun","mon","tue","wed","thu"],"window":{"start":"08:00","end":"20:00"}} (HH:MM 24h, start != end, or null for any time)',
        '- {"type":"set_app_policy","appId":"<exact appId from installedApps/blockedApps/alwaysAllowedApps>","policy":"block"|"allow_always"|"default"}',
        '- {"type":"set_system_policy","settingsBlocked":true,"storeBlocked":true} (include only the boolean fields to change)',
        '- {"type":"set_bonuses","bonuses":{"count":3,"period":"week","minutes":15,"maxPerDay":1}} (or null to disable)',
        ...(input.canUseCustomSchedules ? ['- {"type":"add_schedule","name":"Homework","days":["mon","tue","wed","thu","fri"],"start":"16:00","end":"18:00","action":"block_all"|"allow_only","apps":["<exact appId>"]}'] : [])
    ]

    const system = [
        "You are a direct digital-wellbeing advisor for parents using the Saidatela parental-control app. Parents want only what needs their attention, in as few words as possible.",
        `Write all human-readable text (summary, insights, action titles and reasons) in ${localeLanguage[input.locale]}.`,
        "Review the child's device usage, installed/blocked/always-allowed apps, current rules and recent important timeline events, considering the child's age.",
        "Return ONLY a single JSON object (no markdown, no extra commentary) with this exact shape:",
        '{"summary":"One short sentence","insights":["Short actionable observation"],"actions":[{"title":"Short title","reason":"One short sentence","change":{...}}]}',
        "Supported action `change` objects:",
        ...actionTypes,
        "Rules:",
        "- Doing nothing is a valid and common answer. When nothing needs attention, the summary says so plainly (for example that everything looks fine) and insights and actions are empty arrays.",
        `- insights: at most ${maxInsights}, and only for things the parent should act on or know about to protect the child. Never restate the data or the current rules, never mention what is fine (protection active, no tampering, usage within limits), never repeat the summary.`,
        `- actions: at most ${maxActions}, only when the data clearly supports a change that differs from currentRules. Each insight that needs a change should map to an action.`,
        "- Limited data (few active days or very little usage) is not evidence of a problem: do not tighten limits or hours because usage is below them. If there is too little data to judge, say so in the summary and return no insights or actions.",
        "- Always call out tampering with protection, VPN use or installs of apps clearly unsuitable for the child's age, and suggest the matching safeguard (such as blocking the app, Settings or the app store).",
        "- Mention a missing device permission only if it disables protection.",
        "- For set_app_policy and allow_only schedules, ONLY use exact `appId` values present in the provided data. Never invent appIds. Note that iOS devices do not list apps to the server."
    ].join("\n")

    return [
        {role: "system", content: system},
        {role: "user", content: JSON.stringify(payload)}
    ]
}

// Call any OpenAI-compatible chat completions endpoint (defaults to OpenRouter).
export async function requestChatCompletion(messages: ChatMessage[], fetchImpl: FetchLike = fetch): Promise<{content: string; provider: string; model: string}> {
    const settings = getSettings()
    const {baseUrl, apiKey, model, timeoutMs} = settings.ai.provider
    if (!baseUrl || !apiKey || !model) {
        throw localizedError(503, "server.errors.aiNotConfigured")
    }
    const endpoint = `${baseUrl.replace(/\/+$/, "")}/chat/completions`
    const parsedUrl = new URL(endpoint)
    const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
    }
    if (parsedUrl.hostname === "openrouter.ai" || parsedUrl.hostname.endsWith(".openrouter.ai")) {
        headers["HTTP-Referer"] = settings.app.url
        headers["X-Title"] = settings.app.name
    }

    const send = async (withResponseFormat: boolean): Promise<Response> =>
        fetchImpl(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify({
                model,
                messages,
                temperature: 0.3,
                ...(withResponseFormat ? {response_format: {type: "json_object"}} : {})
            }),
            signal: AbortSignal.timeout(timeoutMs)
        })

    let response: Response
    try {
        response = await send(true)
        // Some OpenAI-compatible providers or models reject response_format; retry once without it.
        if (response.status === 400) {
            logger.warn("Ai.request", `Provider rejected response_format with 400, retrying without it (${model})`)
            response = await send(false)
        }
    } catch (error) {
        logger.error("Ai.request", `Failed calling ${parsedUrl.host}`, error)
        throw localizedError(502, "server.errors.aiRequestFailed")
    }

    if (!response.ok) {
        const bodyText = await response.text().catch(() => "")
        logger.error("Ai.request", `Provider ${parsedUrl.host} returned ${response.status}`, bodyText.slice(0, 300))
        throw localizedError(502, "server.errors.aiRequestFailed")
    }

    const body = (await response.json().catch(() => null)) as {choices?: {message?: {content?: string | {type?: string; text?: string}[]}}[]; model?: string} | null
    const rawContent = body?.choices?.[0]?.message?.content
    const content = typeof rawContent === "string" ? rawContent : Array.isArray(rawContent) ? rawContent.map((part) => part.text ?? "").join("") : ""
    if (!content.trim()) {
        logger.error("Ai.request", `Provider ${parsedUrl.host} returned an empty message`)
        throw localizedError(502, "server.errors.aiInvalidResponse")
    }

    return {content, provider: parsedUrl.host, model: body?.model || model}
}

// Latest recommendations of a family's children, none while the advice is off or not in the plan.
export async function listFamilyRecommendations(family: Doc<FamilyDocument>): Promise<AiRecommendationSummary[]> {
    return isAiAdviceActive(family) ? (await listAiRecommendations(family._id)).map(serializeRecommendation) : []
}

// Run the AI advisor for a child and store the result, replacing the previous one.
export async function generateChildRecommendation(family: Doc<FamilyDocument>, child: Doc<ChildDocument>, childAge: number, options: {locale: Locale; now: Date; fetchImpl?: FetchLike}): Promise<Doc<AiRecommendationDocument>> {
    const {locale, now} = options
    const lookbackDays = getSettings().ai.advice.lookbackDays
    const today = localDate(now, family.timezone)
    const fromDate = addDays(today, -(lookbackDays - 1))
    const eventLookbackDays = Math.min(lookbackDays, effectiveTimelineRetentionDays(family, now))
    const since = new Date(now.getTime() - eventLookbackDays * 24 * 60 * 60 * 1000)

    const [devices, storedUsage, topAppUsage, events] = await Promise.all([
        listDevicesByChild(child._id),
        getUsageRange(child._id, fromDate, today),
        listTopAppUsage(child._id, fromDate, today, maxPromptTopUsageApps),
        listEventsSince(child._id, since, importantEventTypes, maxPromptEvents)
    ])
    const installedApps = mergeInstalledApps(devices)
    const usageByDate = new Map(storedUsage.map((day) => [day.date, day]))
    const usageDays: {date: string; usedMinutes: number; extraMinutes: number; limitMinutes: number | null}[] = []
    for (let date = fromDate; date <= today; date = addDays(date, 1)) {
        const totals = totalsOf(usageByDate.get(date) ?? null, date)
        const dayRule = effectiveDay(child.config, date)
        usageDays.push({
            date,
            usedMinutes: Math.round(totals.usedSeconds / 60),
            extraMinutes: totals.extraMinutes,
            limitMinutes: dayRule.dailyLimitMinutes
        })
    }

    const canUseCustomSchedules = planLimits(family).customSchedules
    const messages = buildRecommendationMessages({
        childAge,
        locale,
        lookbackDays,
        eventLookbackDays,
        timezone: family.timezone,
        canUseCustomSchedules,
        config: child.config,
        devices,
        installedApps,
        topAppUsage,
        usageDays,
        events
    })

    const completion = await requestChatCompletion(messages, options.fetchImpl)

    // Build the complete list of known apps (installed + already configured) for strict appId validation.
    const knownMap = new Map<string, KnownAppInfo>(installedApps.map((app) => [app.appId, {appId: app.appId, name: app.name}]))
    for (const entry of child.config.apps) {
        if (!knownMap.has(entry.appId)) {
            knownMap.set(entry.appId, {appId: entry.appId, name: entry.appId})
        }
    }

    const parsed = parseRecommendationResponse(completion.content, [...knownMap.values()], canUseCustomSchedules)
    const stored: Doc<AiRecommendationDocument> = {
        _id: createId(),
        familyId: family._id,
        childId: child._id,
        childAge,
        locale,
        provider: completion.provider,
        model: completion.model,
        lookbackDays,
        summary: parsed.summary,
        insights: parsed.insights,
        actions: parsed.actions,
        createdAt: now
    }
    // Before the actions can be applied, so a failure is retried and applying one always ends the period.
    if (stored.actions.length) {
        await markAiAdvicePending(family._id, now)
    }
    await upsertAiRecommendation(stored)
    logger.info("Ai.recommend", `Child ${child._id}`, `Model ${stored.model}`, `${stored.actions.length} actions`)
    return stored
}

// Apply one recommended action to the child's configuration, sync devices and mark the action applied.
export async function applyRecommendationAction(event: H3Event, context: AuthContext, child: Doc<ChildDocument>, actionId: string): Promise<{child: ChildSummary; recommendation: AiRecommendationSummary}> {
    assertAiAdvice(context.family)
    return serializeByKey(`ai-apply:${child._id}`, async () => {
        const recommendation = await getAiRecommendation(child._id)
        if (!recommendation || recommendation.familyId !== context.family._id || !context.family.aiAdviceEnabled) {
            throw localizedError(404, "server.errors.aiRecommendationNotFound")
        }
        const index = recommendation.actions.findIndex((entry) => entry.id === actionId)
        if (index === -1) {
            throw localizedError(404, "server.errors.aiActionNotFound")
        }
        const action = recommendation.actions[index]!
        const freshChild = await getChild(child._id)
        if (!freshChild) {
            throw localizedError(404, "server.errors.childNotFound")
        }

        // Idempotent: an action already applied returns the latest child and recommendation state.
        if (action.appliedAt) {
            const summary = await serializeChild(freshChild, context.family)
            return {child: summary, recommendation: serializeRecommendation(recommendation)}
        }

        if (action.change.type === "add_schedule") {
            assertCustomSchedules(context.family, freshChild.config.schedules.length + 1)
        }

        const patch = actionToConfigPatch(freshChild.config, action.change)
        const updatedChild = await updateChildEntry(event, context, freshChild, {config: patch})

        const now = new Date()
        const updatedActions = recommendation.actions.map((entry, idx) => (idx === index ? {...entry, appliedAt: now.toISOString()} : entry))
        // Cleared first: a retry after the action is marked as applied returns early.
        await clearAiAdvicePending(context.family._id)
        await updateAiRecommendationActions(recommendation._id, updatedActions)
        logger.info("Ai.applyAction", `Child ${child._id}`, `Action ${actionId}`, action.change.type)
        return {child: updatedChild, recommendation: serializeRecommendation({...recommendation, actions: updatedActions})}
    })
}
