// MCP tool handlers: resolve the names parents use and run the shared domain actions.
import type {H3Event} from "h3"
import {z} from "zod"
import {isValidTimezone, localDate, startOfNextLocalDay} from "~~/shared/time"
import {timelineRetentionOptions, type ChildDocument, type DeviceDocument, type TimelineRetentionDays} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {isId} from "../../data/ids"
import {compareAndSetChildConfig, getChild, listChildren, listDevicesByChild, listInvites, listUsersByFamily, updateDevice} from "../../data/records"
import {assertFamilyOwner, type AuthContext} from "../auth/session"
import {getSettings} from "../../utils/settings"
import {createPortalSession, isBillingConfigured, startCheckout} from "../billing/stripe"
import {createChildEntry, deleteChildEntry, grantExtraTime, updateChildEntry} from "../children/manage"
import {childConfigPatchSchema} from "../children/config"
import {mergeInstalledApps, serializeChild, serializeChildren} from "../children/serialize"
import {enqueueCommand, enqueueForChild} from "../devices/commands"
import {createUnlockCode, issueNewPairingCode, listFamilyDevices, registerDevice, removeDevice, reactivateDevice, requestDeviceLocation, updateDeviceDetails} from "../devices/manage"
import {serializeDevice} from "../devices/serialize"
import {effectiveTimelineRetentionDays, isDeviceEntitled} from "../family/entitlement"
import {childTimeline, recordEvent, recordEvents} from "../events/record"
import {removeMember} from "../family/account"
import {cancelFamilyInvite, inviteParent, updateFamilyDetails} from "../family/manage"
import {serializeFamily} from "../family/serialize"
import {listFamilyNotifications, markFamilyNotificationsRead} from "../notifications/notify"
import {decideFamilyTimeRequest, listFamilyTimeRequests} from "../time-requests/requests"
import {getAppUsage} from "../usage/app-usage"
import {getUsageRange} from "../usage/usage"
import {McpToolError} from "./errors"
import {appBlockedEventData, appsAllowedEventData, commitAppsBlocked, describeAppUsage, describeScreenTime, screenTimeByDevice, screenTimeDays} from "./present"
import {resolveApps, resolveFamilyDevice, resolveNamed, resolveUsageRange} from "./resolve"

const periodSchema = z.enum(["today", "yesterday", "last_7_days", "last_week"]).optional()

const rangeSchema = z.object({
    period: periodSchema,
    from: z.string().optional(),
    to: z.string().optional()
})

const childSchema = {child: z.string()}

const screenTimeSchema = rangeSchema.extend(childSchema)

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

const updateFamilySchema = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    timezone: z.string().refine(isValidTimezone, "Unknown timezone").optional(),
    timelineRetentionDays: z
        .number()
        .int()
        .refine((value): value is TimelineRetentionDays => timelineRetentionOptions.includes(value as TimelineRetentionDays), "Unsupported timeline retention")
        .optional()
})

const inviteParentSchema = z.object({email: z.email()})

const cancelInviteSchema = z.object({invite: z.string()})

const removeParentSchema = z.object({parent: z.string()})

const getChildSchema = z.object(childSchema)

const createChildSchema = z.object({
    name: z.string().trim().min(1).max(60),
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional()
})

const updateChildSchema = z.object({
    child: z.string(),
    name: z.string().trim().min(1).max(60).optional(),
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional()
})

const deleteChildSchema = z.object(childSchema)

const childConfigSchema = z.object({
    child: z.string(),
    config: childConfigPatchSchema
})

const extraTimeSchema = z.object({
    child: z.string(),
    minutes: z.number().int().positive()
})

const timelineSchema = z.object({
    child: z.string(),
    device: z.string().optional(),
    limit: z.number().int().min(1).max(200).default(50),
    before: z
        .string()
        .refine((value) => !Number.isNaN(Date.parse(value)), "Expected an ISO timestamp")
        .optional()
})

const timeRequestsSchema = z.object({
    child: z.string().optional(),
    pending_only: z.boolean().optional()
})

const decideRequestSchema = z.object({request: z.string()})

const deviceNameSchema = z.object({
    device: z.string(),
    child: z.string().optional()
})

const addDeviceSchema = z.object({
    child: z.string(),
    name: z.string().trim().min(1).max(60),
    platform: z.enum(["android", "ios", "windows", "macos"])
})

const updateDeviceSchema = z.object({
    device: z.string(),
    name: z.string().trim().min(1).max(60).optional(),
    child: z.string().optional()
})

const checkoutSchema = z.object({plan: z.enum(["plus", "max"])})

// One registered tool call: the zod schema the arguments are parsed with and the handler.
export interface ToolCall {
    schema: z.ZodType
    run: (event: H3Event, context: AuthContext, args: any) => Promise<string>
}

// Name the parent on timeline events.
function parentLabel(context: AuthContext): string {
    return context.user.displayName || context.user.email
}

// Load the children of the signed-in family.
function familyChildren(context: AuthContext): Promise<Doc<ChildDocument>[]> {
    return listChildren(context.family._id)
}

// Find a child by the name the parent used.
async function namedChild(context: AuthContext, name: string): Promise<Doc<ChildDocument>> {
    const children = await familyChildren(context)
    const match = resolveNamed(
        children.map((child) => ({id: child._id, name: child.name})),
        name,
        "child"
    )
    return children.find((child) => child._id === match.id)!
}

// Find a device by the name the parent used, scoped to a named child when `childQuery` is given,
// otherwise matched across every device of the family.
async function namedDevice(context: AuthContext, deviceQuery: string, childQuery?: string): Promise<Doc<DeviceDocument>> {
    const children = await familyChildren(context)
    const byId = new Map<string, Doc<DeviceDocument>>()
    const structure = await Promise.all(
        children.map(async (child) => ({
            id: child._id,
            name: child.name,
            devices: (await listDevicesByChild(child._id)).map((device) => {
                byId.set(device._id, device)
                return {id: device._id, name: device.name}
            })
        }))
    )
    const {deviceId} = resolveFamilyDevice(structure, deviceQuery, childQuery)
    return byId.get(deviceId)!
}

// --- Usage answers ---

// Screen time for a child over the requested range.
async function screenTime(context: AuthContext, args: z.infer<typeof screenTimeSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const today = localDate(new Date(), context.family.timezone)
    const range = resolveUsageRange(today, args)
    const [stored, devices] = await Promise.all([getUsageRange(child._id, range.from, range.to), listDevicesByChild(child._id)])
    const names = new Map(devices.map((device) => [device._id, device.name]))
    return describeScreenTime(child.name, range, screenTimeDays(stored, range.from, range.to), screenTimeByDevice(stored, names))
}

// Per-app usage for a child over the requested range.
async function appUsage(context: AuthContext, args: z.infer<typeof appUsageSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const devices = await listDevicesByChild(child._id)
    const resolved = resolveApps(mergeInstalledApps(devices), args.app)
    const today = localDate(new Date(), context.family.timezone)
    const range = resolveUsageRange(today, args)
    const days = await getAppUsage(child._id, resolved.appIds, range.from, range.to)
    return describeAppUsage(child.name, resolved.label, range, days)
}

// Block an app on every device of a child and write one timeline event per device.
async function blockApp(context: AuthContext, args: z.infer<typeof blockAppSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const devices = await listDevicesByChild(child._id)
    const resolved = resolveApps(mergeInstalledApps(devices), args.app)
    await commitAppsBlocked(
        resolved.appIds,
        async () => {
            const fresh = await getChild(child._id)
            if (!fresh) {
                return null
            }
            return {config: fresh.config, updatedAt: fresh.updatedAt}
        },
        async (config, expectedUpdatedAt, now) => compareAndSetChildConfig(child._id, expectedUpdatedAt, config, now)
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
    const device = await namedDevice(context, args.device, args.child)
    const until = startOfNextLocalDay(new Date(), context.family.timezone)
    const now = new Date()
    await updateDevice(device._id, {allowAllAppsUntil: until, forceBlocked: false, forceBlockedUntil: null, updatedAt: now})
    const by = parentLabel(context)
    await recordEvent(context.family._id, child._id, {type: "apps_allowed", deviceId: device._id, data: appsAllowedEventData(until, by)})
    if (device.status === "active") {
        await enqueueCommand({...device, updatedAt: now, allowAllAppsUntil: until}, "sync")
    }
    return `All apps on ${device.name} are allowed until the end of today (${context.family.timezone}). Settings stays blocked. Daily screen time and allowed hours still apply. The device restores the other rules when today ends, even if it is offline.`
}

// --- Family and parents ---

// Family summary with members, invites and plan limits.
async function familySummary(context: AuthContext): Promise<string> {
    return JSON.stringify(await serializeFamily(context.family))
}

// Rename the family, change its timezone or update timeline retention.
async function updateFamily(context: AuthContext, args: z.infer<typeof updateFamilySchema>): Promise<string> {
    const summary = await updateFamilyDetails(context, args)
    return `Family settings saved. Name: ${summary.name}. Timezone: ${summary.timezone}. Timeline retention: ${summary.timelineRetentionDays} days.`
}

// Invite a parent by email (owner only). Returns the invite link when mail is not configured.
async function inviteParentTool(context: AuthContext, args: z.infer<typeof inviteParentSchema>): Promise<string> {
    assertFamilyOwner(context)
    const result = await inviteParent(context, args.email)
    const sent = result.link ? `Email is not configured, so share this invite link with them: ${result.link}` : "They receive an email with a link to join."
    return `Invited ${args.email} to your family. ${sent}`
}

// Cancel a pending invite, addressed by id or by the invited email.
async function cancelInvite(context: AuthContext, args: z.infer<typeof cancelInviteSchema>): Promise<string> {
    assertFamilyOwner(context)
    let inviteId = args.invite
    if (!isId(inviteId)) {
        const invites = await listInvites(context.family._id, new Date())
        inviteId = resolveNamed(
            invites.map((invite) => ({id: invite._id, name: invite.email})),
            inviteId,
            "invite"
        ).id
    }
    await cancelFamilyInvite(context, inviteId)
    return "The invitation was cancelled."
}

// Remove a linked parent (owner only), addressed by id, name or email.
async function removeParentTool(context: AuthContext, args: z.infer<typeof removeParentSchema>): Promise<string> {
    assertFamilyOwner(context)
    const members = await listUsersByFamily(context.family._id)
    let member = isId(args.parent) ? members.find((entry) => entry._id === args.parent) : undefined
    if (!member) {
        const match = resolveNamed(
            members.map((entry) => ({id: entry._id, name: entry.displayName ? `${entry.displayName} (${entry.email})` : entry.email})),
            args.parent,
            "parent"
        )
        member = members.find((entry) => entry._id === match.id)
    }
    if (!member) {
        throw new McpToolError(`No parent "${args.parent}" in this family`)
    }
    await removeMember(context.family, member._id)
    return `Removed ${member.displayName || member.email} from your family. They keep their account with a new empty family.`
}

// --- Children ---

// Every child with devices, today's usage and configuration.
async function childrenList(context: AuthContext): Promise<string> {
    return JSON.stringify(await serializeChildren(context.family))
}

// One child with devices, today's usage and configuration.
async function childDetails(context: AuthContext, args: z.infer<typeof getChildSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    return JSON.stringify(await serializeChild(child, context.family))
}

// Register a child with the default screen time configuration.
async function childCreate(context: AuthContext, args: z.infer<typeof createChildSchema>): Promise<string> {
    const summary = await createChildEntry(context, {name: args.name, color: args.color ?? "#2f5bea"})
    return `Added ${summary.name} with the default screen time rules.`
}

// Rename a child or change its color.
async function childUpdate(event: H3Event, context: AuthContext, args: z.infer<typeof updateChildSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const summary = await updateChildEntry(event, context, child, {name: args.name, color: args.color})
    return `Updated ${summary.name}.`
}

// Delete a child and everything attached to it.
async function childDelete(context: AuthContext, args: z.infer<typeof deleteChildSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    await deleteChildEntry(context, child)
    return `Removed ${child.name} together with their devices, usage history and rules.`
}

// Replace sections of a child's configuration (daily limits, allowed hours, app policies, system
// blocks, schedules, holiday mode). The patch replaces each section it names.
async function childConfigUpdate(event: H3Event, context: AuthContext, args: z.infer<typeof childConfigSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const summary = await updateChildEntry(event, context, child, {config: args.config})
    return `Updated the rules for ${summary.name}. The devices will sync the change.`
}

// Grant extra screen time for today.
async function extraTime(event: H3Event, context: AuthContext, args: z.infer<typeof extraTimeSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const summary = await grantExtraTime(event, context, child, args.minutes)
    const note = summary.bonuses?.remaining === 0 ? ` Note: ${child.name} already used every time bonus of this ${summary.bonuses.period}.` : ""
    return `Gave ${child.name} ${args.minutes} extra minutes for today. The devices are being notified.${note}`
}

// Timeline of a child, optionally filtered by device.
async function timeline(context: AuthContext, args: z.infer<typeof timelineSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const device = args.device ? await namedDevice(context, args.device, child.name) : undefined
    return JSON.stringify(await childTimeline(context.family._id, child._id, {deviceId: device?._id, before: args.before ? new Date(args.before) : undefined, retentionDays: effectiveTimelineRetentionDays(context.family)}, args.limit))
}

// --- Notifications ---

// Recent dashboard notifications of the family, in English like the rest of the MCP output.
async function notificationsList(context: AuthContext): Promise<string> {
    return JSON.stringify(await listFamilyNotifications(context.family, "en", {level: context.user.preferences?.notificationLevel}))
}

// Mark dashboard notifications visible to the parent as read.
async function notificationsRead(context: AuthContext): Promise<string> {
    const level = context.user.preferences?.notificationLevel
    await markFamilyNotificationsRead(context.family._id, undefined, level)
    return level === "important" ? "All important notifications are marked as read." : "All notifications are marked as read."
}

// --- Extra time requests ---

// Pending and recent extra-time requests, with the ids the decision tools need.
async function timeRequestsList(context: AuthContext, args: z.infer<typeof timeRequestsSchema>): Promise<string> {
    const child = args.child ? await namedChild(context, args.child) : undefined
    const requests = await listFamilyTimeRequests(context, {childId: child?._id, pendingOnly: args.pending_only})
    if (requests.length === 0) {
        return "No extra-time requests."
    }
    return requests.map((request) => `- [${request.id}] ${request.childName ?? "A child"} asked for ${request.minutes} more minutes${request.deviceName ? ` on ${request.deviceName}` : ""} (${request.date}): ${request.status}`).join("\n")
}

// Decide one request exactly once.
async function timeRequestDecide(context: AuthContext, args: z.infer<typeof decideRequestSchema>, decision: "approve" | "deny"): Promise<string> {
    const summary = await decideFamilyTimeRequest(context, args.request, decision)
    return decision === "approve" ? `Approved: ${summary.childName ?? "The child"} gets ${summary.minutes} more minutes today.` : `Denied: ${summary.childName ?? "the child"}'s request for ${summary.minutes} minutes.`
}

// --- Devices ---

// Every device of the family.
async function devicesList(context: AuthContext): Promise<string> {
    return JSON.stringify(await listFamilyDevices(context))
}

// One device including its installed apps.
async function deviceDetails(context: AuthContext, args: z.infer<typeof deviceNameSchema>): Promise<string> {
    const device = await namedDevice(context, args.device, args.child)
    return JSON.stringify({...serializeDevice(device, undefined, new Date(), await isDeviceEntitled(context.family, device._id)), apps: device.apps ?? []})
}

// Register a device for a child and return its pairing code.
async function deviceAdd(context: AuthContext, args: z.infer<typeof addDeviceSchema>): Promise<string> {
    const child = await namedChild(context, args.child)
    const summary = await registerDevice(context, child, {name: args.name, platform: args.platform})
    return `Added "${summary.name}". Pair it in the child app with code ${summary.pairing?.code} (valid until ${summary.pairing?.expiresAt}).`
}

// Rename a device or move it to another child.
async function deviceUpdate(event: H3Event, context: AuthContext, args: z.infer<typeof updateDeviceSchema>): Promise<string> {
    const device = await namedDevice(context, args.device)
    const target = args.child ? await namedChild(context, args.child) : undefined
    const summary = await updateDeviceDetails(event, context, device, {name: args.name, childId: target?._id})
    const moved = target && target._id !== device.childId ? ` and moved to ${target.name}` : ""
    return `Device "${summary.name}" updated${moved}.`
}

// Unlink and delete a device.
async function deviceDelete(event: H3Event, context: AuthContext, args: z.infer<typeof deviceNameSchema>): Promise<string> {
    const device = await namedDevice(context, args.device, args.child)
    await removeDevice(event, context, device)
    return `Removed "${device.name}". The app on it notices on its next request and removes its protections.`
}

// Issue a fresh pairing code for a device that has not been paired yet.
async function devicePairingCode(event: H3Event, context: AuthContext, args: z.infer<typeof deviceNameSchema>): Promise<string> {
    const device = await namedDevice(context, args.device, args.child)
    const summary = await issueNewPairingCode(event, context, device)
    return `New pairing code for "${device.name}": ${summary.pairing?.code} (valid until ${summary.pairing?.expiresAt}).`
}

// Ask a device to report its location.
async function deviceLocate(context: AuthContext, args: z.infer<typeof deviceNameSchema>): Promise<string> {
    const device = await namedDevice(context, args.device, args.child)
    await requestDeviceLocation(context, device)
    return `Asked "${device.name}" to report its location. It shows on the map once the device responds.`
}

// Show the current guardian code that pauses protection on a device, even offline.
async function deviceGuardianCode(event: H3Event, context: AuthContext, args: z.infer<typeof deviceNameSchema>): Promise<string> {
    const device = await namedDevice(context, args.device, args.child)
    const result = createUnlockCode(event, context, device)
    return `Guardian code for "${device.name}": ${result.code}. Type it on the device to pause protection; it works offline, once, until ${result.expiresAt}.`
}

// Resume protection on a device.
async function deviceReactivate(event: H3Event, context: AuthContext, args: z.infer<typeof deviceNameSchema>): Promise<string> {
    const device = await namedDevice(context, args.device, args.child)
    await reactivateDevice(event, context, device)
    return `Protection on "${device.name}" was resumed.`
}

// --- Billing (owner only) ---

// Stripe Checkout link for a paid plan.
async function checkoutLink(context: AuthContext, args: z.infer<typeof checkoutSchema>): Promise<string> {
    assertFamilyOwner(context)
    if (!isBillingConfigured()) {
        throw new McpToolError("Billing is not configured yet")
    }
    const result = await startCheckout(context.family, context.user, args.plan)
    // A change of the running subscription is charged right away, so the owner reviews and confirms it on the website.
    const url = "url" in result ? result.url : `${getSettings().app.url}/pricing?highlight=${args.plan}`
    return `Checkout link for the ${args.plan === "plus" ? "Plus" : "Max"} plan: ${url}`
}

// Stripe customer portal link.
async function portalLink(context: AuthContext): Promise<string> {
    assertFamilyOwner(context)
    if (!isBillingConfigured()) {
        throw new McpToolError("Billing is not configured yet")
    }
    const url = await createPortalSession(context.family)
    return `Billing portal link: ${url}`
}

// Tool name to its argument schema and handler. Tools without arguments use an empty object schema.
export const toolCalls: Record<string, ToolCall> = {
    get_screen_time: {schema: screenTimeSchema, run: (event, context, args) => screenTime(context, args)},
    get_app_usage: {schema: appUsageSchema, run: (event, context, args) => appUsage(context, args)},
    block_app: {schema: blockAppSchema, run: (event, context, args) => blockApp(context, args)},
    allow_all_apps: {schema: allowAllSchema, run: (event, context, args) => allowAllApps(context, args)},
    get_family: {schema: z.object({}), run: (event, context) => familySummary(context)},
    update_family: {schema: updateFamilySchema, run: (event, context, args) => updateFamily(context, args)},
    invite_parent: {schema: inviteParentSchema, run: (event, context, args) => inviteParentTool(context, args)},
    cancel_invite: {schema: cancelInviteSchema, run: (event, context, args) => cancelInvite(context, args)},
    remove_parent: {schema: removeParentSchema, run: (event, context, args) => removeParentTool(context, args)},
    list_children: {schema: z.object({}), run: (event, context) => childrenList(context)},
    get_child: {schema: getChildSchema, run: (event, context, args) => childDetails(context, args)},
    create_child: {schema: createChildSchema, run: (event, context, args) => childCreate(context, args)},
    update_child: {schema: updateChildSchema, run: (event, context, args) => childUpdate(event, context, args)},
    delete_child: {schema: deleteChildSchema, run: (event, context, args) => childDelete(context, args)},
    update_child_config: {schema: childConfigSchema, run: (event, context, args) => childConfigUpdate(event, context, args)},
    grant_extra_time: {schema: extraTimeSchema, run: (event, context, args) => extraTime(event, context, args)},
    get_timeline: {schema: timelineSchema, run: (event, context, args) => timeline(context, args)},
    list_notifications: {schema: z.object({}), run: (event, context) => notificationsList(context)},
    mark_notifications_read: {schema: z.object({}), run: (event, context) => notificationsRead(context)},
    list_time_requests: {schema: timeRequestsSchema, run: (event, context, args) => timeRequestsList(context, args)},
    approve_time_request: {schema: decideRequestSchema, run: (event, context, args) => timeRequestDecide(context, args, "approve")},
    deny_time_request: {schema: decideRequestSchema, run: (event, context, args) => timeRequestDecide(context, args, "deny")},
    list_devices: {schema: z.object({}), run: (event, context) => devicesList(context)},
    get_device: {schema: deviceNameSchema, run: (event, context, args) => deviceDetails(context, args)},
    add_device: {schema: addDeviceSchema, run: (event, context, args) => deviceAdd(context, args)},
    update_device: {schema: updateDeviceSchema, run: (event, context, args) => deviceUpdate(event, context, args)},
    delete_device: {schema: deviceNameSchema, run: (event, context, args) => deviceDelete(event, context, args)},
    new_pairing_code: {schema: deviceNameSchema, run: (event, context, args) => devicePairingCode(event, context, args)},
    locate_device: {schema: deviceNameSchema, run: (event, context, args) => deviceLocate(context, args)},
    get_guardian_code: {schema: deviceNameSchema, run: (event, context, args) => deviceGuardianCode(event, context, args)},
    reactivate_device: {schema: deviceNameSchema, run: (event, context, args) => deviceReactivate(event, context, args)},
    get_checkout_link: {schema: checkoutSchema, run: (event, context, args) => checkoutLink(context, args)},
    get_billing_portal_link: {schema: z.object({}), run: (event, context) => portalLink(context)}
}
