// MCP tools a parent can ask an assistant to run against their family.
import {z} from "zod"
import type {ObjectId} from "mongodb"
import {localDate, startOfNextLocalDay} from "~~/shared/time"
import type {ChildDocument, DeviceDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import type {AuthContext} from "../auth/session"
import {mergeInstalledApps} from "../children/serialize"
import {enqueueCommand, enqueueForChild} from "../devices/commands"
import {recordEvent, recordEvents} from "../events/record"
import {getAppUsage} from "../usage/app-usage"
import {getUsageRange} from "../usage/usage"
import {McpToolError} from "./errors"
import {appBlockedEventData, appsAllowedEventData, commitAppsBlocked, describeAppUsage, describeScreenTime, screenTimeByDevice, screenTimeDays} from "./present"
import type {McpToolDefinition} from "./protocol"
import {resolveApps, resolveNamed, resolveUsageRange} from "./resolve"
import logger from "../../utils/logger"

const periodSchema = z.enum(["today", "yesterday", "last_7_days", "last_week"]).optional()

const rangeSchema = z.object({
    period: periodSchema,
    from: z.string().optional(),
    to: z.string().optional()
})

const screenTimeSchema = rangeSchema.extend({
    child: z.string()
})

const appUsageSchema = rangeSchema.extend({
    child: z.string(),
    app: z.string()
})

const blockAppSchema = z.object({
    child: z.string(),
    app: z.string()
})

const allowAllSchema = z.object({
    child: z.string(),
    device: z.string(),
    until: z.literal("end_of_day").optional()
})

const objectSchema = {type: "object"}

// Tools exposed to the assistant. Names are what the model calls.
export const mcpTools: McpToolDefinition[] = [
    {
        name: "get_screen_time",
        description:
            'How much screen time a child has used over a date range, across all of their devices. Use for questions like "How much screen time has Joe had last week?". last_week is the previous Monday–Sunday in the family timezone. last_7_days is the seven days ending today.',
        inputSchema: {
            ...objectSchema,
            properties: {
                child: {type: "string", description: "Child's name as shown in the parents dashboard"},
                period: {type: "string", enum: ["today", "yesterday", "last_7_days", "last_week"], description: "Relative range in the family timezone. Ignored when from and to are set."},
                from: {type: "string", description: "Start date YYYY-MM-DD, inclusive"},
                to: {type: "string", description: "End date YYYY-MM-DD, inclusive"}
            },
            required: ["child"]
        },
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "get_app_usage",
        description: 'How much time a child spent in one app over a date range, summed across their devices. Use for questions like "How much time has Anna spent on WhatsApp yesterday?". Match the app by the name the parent uses.',
        inputSchema: {
            ...objectSchema,
            properties: {
                child: {type: "string", description: "Child's name as shown in the parents dashboard"},
                app: {type: "string", description: "App name, such as WhatsApp or YouTube"},
                period: {type: "string", enum: ["today", "yesterday", "last_7_days", "last_week"]},
                from: {type: "string", description: "Start date YYYY-MM-DD, inclusive"},
                to: {type: "string", description: "End date YYYY-MM-DD, inclusive"}
            },
            required: ["child", "app"]
        },
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "block_app",
        description: 'Block an app on every device that belongs to a child. Use for requests like "Block the YouTube app on all of Jack\'s devices". The block stays until a parent changes the app policy.',
        inputSchema: {
            ...objectSchema,
            properties: {
                child: {type: "string", description: "Child's name as shown in the parents dashboard"},
                app: {type: "string", description: "App name to block, such as YouTube"}
            },
            required: ["child", "app"]
        },
        annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true}
    },
    {
        name: "allow_all_apps",
        description:
            "Allow every app on one of a child's devices until the end of today in the family timezone. Use for requests like \"Allow all apps on Jane's tablet for the rest of the day\". The daily screen time limit and allowed hours still apply. Pass until as end_of_day.",
        inputSchema: {
            ...objectSchema,
            properties: {
                child: {type: "string", description: "Child's name as shown in the parents dashboard"},
                device: {type: "string", description: "Device name as shown in the parents dashboard, such as Jane's tablet"},
                until: {type: "string", enum: ["end_of_day"], description: "How long apps stay allowed. Only end_of_day is supported."}
            },
            required: ["child", "device"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    }
]

// Run one tool for the signed-in parent. Failures become tool errors the assistant can explain.
export async function callMcpTool(context: AuthContext, name: string, args: Record<string, unknown>): Promise<string> {
    logger.info("Mcp.tool", `User ${context.user._id.toHexString()}`, name)
    if (name === "get_screen_time") {
        return screenTime(context, parse(screenTimeSchema, args))
    }
    if (name === "get_app_usage") {
        return appUsage(context, parse(appUsageSchema, args))
    }
    if (name === "block_app") {
        return blockApp(context, parse(blockAppSchema, args))
    }
    if (name === "allow_all_apps") {
        return allowAllApps(context, parse(allowAllSchema, args))
    }
    throw new McpToolError(`Unknown tool: ${name}`)
}

// Validate tool arguments and surface the first problem as a tool error.
function parse<T>(schema: z.ZodType<T>, args: Record<string, unknown>): T {
    const parsed = schema.safeParse(args)
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? "Invalid arguments")
    }
    return parsed.data
}

// Name the parent on timeline events.
function parentLabel(context: AuthContext): string {
    return context.user.displayName || context.user.email
}

// Load the children of the signed-in family.
async function familyChildren(familyId: ObjectId): Promise<(ChildDocument & {_id: ObjectId})[]> {
    const db = await collections()
    return db.children.find({familyId}).toArray() as Promise<(ChildDocument & {_id: ObjectId})[]>
}

// Load the devices of one child.
async function childDevices(childId: ObjectId): Promise<(DeviceDocument & {_id: ObjectId})[]> {
    const db = await collections()
    return db.devices.find({childId}).toArray() as Promise<(DeviceDocument & {_id: ObjectId})[]>
}

// Find a child by the name the parent used.
async function namedChild(context: AuthContext, name: string): Promise<ChildDocument & {_id: ObjectId}> {
    const children = await familyChildren(context.family._id)
    const match = resolveNamed(
        children.map((child) => ({id: child._id.toHexString(), name: child.name})),
        name,
        "child"
    )
    return children.find((child) => child._id.toHexString() === match.id)!
}

// Screen time for a child over the requested range.
async function screenTime(context: AuthContext, args: z.infer<typeof screenTimeSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const today = localDate(new Date(), context.family.timezone)
    const range = resolveUsageRange(today, args)
    const [stored, devices] = await Promise.all([getUsageRange(child._id, range.from, range.to), childDevices(child._id)])
    const names = new Map(devices.map((device) => [device._id.toHexString(), device.name]))
    return describeScreenTime(child.name, range, screenTimeDays(stored, range.from, range.to), screenTimeByDevice(stored, names))
}

// Per-app usage for a child over the requested range.
async function appUsage(context: AuthContext, args: z.infer<typeof appUsageSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const devices = await childDevices(child._id)
    const resolved = resolveApps(mergeInstalledApps(devices), args.app)
    const today = localDate(new Date(), context.family.timezone)
    const range = resolveUsageRange(today, args)
    const days = await getAppUsage(child._id, resolved.appIds, range.from, range.to)
    return describeAppUsage(child.name, resolved.label, range, days)
}

// Block an app on every device of a child and write one timeline event per device.
async function blockApp(context: AuthContext, args: z.infer<typeof blockAppSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const devices = await childDevices(child._id)
    const resolved = resolveApps(mergeInstalledApps(devices), args.app)
    const db = await collections()
    await commitAppsBlocked(
        resolved.appIds,
        async () => {
            const fresh = await db.children.findOne({_id: child._id})
            if (!fresh) {
                return null
            }
            return {config: fresh.config, updatedAt: fresh.updatedAt}
        },
        async (config, expectedUpdatedAt, now) => {
            const result = await db.children.updateOne({_id: child._id, updatedAt: expectedUpdatedAt}, {$set: {config, updatedAt: now}})
            return result.matchedCount === 1
        }
    )
    const by = parentLabel(context)
    const data = appBlockedEventData(resolved.label, resolved.appIds, by)
    if (devices.length === 0) {
        await recordEvent(context.family._id, child._id, {type: "app_blocked", data})
    } else {
        await recordEvents(
            context.family._id,
            child._id,
            devices.map((device) => ({type: "app_blocked" as const, deviceId: device._id, data}))
        )
    }
    await enqueueForChild(child._id, "sync")
    const count = devices.length
    return `Blocked ${resolved.label} on all of ${child.name}'s devices${count ? ` (${count})` : ""}. The devices will sync the new rule.`
}

// Allow every app on one device until the end of the family day, and write a timeline event.
async function allowAllApps(context: AuthContext, args: z.infer<typeof allowAllSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const devices = await childDevices(child._id)
    const match = resolveNamed(
        devices.map((device) => ({id: device._id.toHexString(), name: device.name})),
        args.device,
        "device"
    )
    const device = devices.find((entry) => entry._id.toHexString() === match.id)!
    const until = startOfNextLocalDay(new Date(), context.family.timezone)
    const now = new Date()
    const db = await collections()
    await db.devices.updateOne({_id: device._id}, {$set: {allowAllAppsUntil: until, updatedAt: now}})
    const by = parentLabel(context)
    await recordEvent(context.family._id, child._id, {type: "apps_allowed", deviceId: device._id, data: appsAllowedEventData(until, by)})
    if (device.status === "active") {
        await enqueueCommand({...device, updatedAt: now, allowAllAppsUntil: until}, "sync")
    }
    return `All apps on ${device.name} are allowed until the end of today (${context.family.timezone}). Settings stays blocked. Daily screen time and allowed hours still apply. The device restores the other rules when today ends, even if it is offline.`
}
