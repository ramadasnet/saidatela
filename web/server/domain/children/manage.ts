// Child lifecycle and rule changes shared by the parent API routes and the MCP tools.
import type {H3Event} from "h3"
import type {ChildSummary} from "~~/shared/types/api"
import {defaultChildConfig, defaultDailyLimitForAge, resolveChildAge} from "~~/shared/screen-time"
import {localDate} from "~~/shared/time"
import type {ChildDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {insertChild, updateChild} from "../../data/records"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import type {AuthContext} from "../auth/session"
import {clearPendingForChild, enqueueForChild} from "../devices/commands"
import {recordEvent} from "../events/record"
import {assertCanAddChild, assertCustomSchedules, assertLocationSchedules, enforceChildLimit} from "../family/entitlement"
import {addExtraTime, clearExtraTime} from "../usage/usage"
import {applyConfigPatch, type ChildConfigPatch} from "./config"
import {deleteChildRecords} from "./remove"
import {serializeChild} from "./serialize"
import {localizedError} from "../../utils/i18n"

// Register a child with the default screen time configuration and return its summary.
export async function createChildEntry(context: AuthContext, input: {name: string; birthYear?: number; birthMonth?: number; color: string}): Promise<ChildSummary> {
    const {family, user} = context
    await assertCanAddChild(family)
    const screenTime = getSettings().screenTime
    const now = new Date()
    const today = localDate(now, family.timezone)
    const dailyLimitMinutes = defaultDailyLimitForAge(resolveChildAge(input, today), screenTime.defaults.dailyLimitMinutes)
    const child = {
        _id: createId(),
        familyId: family._id,
        name: input.name,
        ...(input.birthYear !== undefined ? {birthYear: input.birthYear} : {}),
        ...(input.birthMonth !== undefined ? {birthMonth: input.birthMonth} : {}),
        color: input.color,
        config: defaultChildConfig(dailyLimitMinutes, screenTime.defaults.window),
        createdAt: now,
        updatedAt: now
    }
    await insertChild(child)
    // The pre-check cannot see concurrent creates: re-check after the insert and roll back the
    // excess so the plan limit holds even under a race.
    await enforceChildLimit(family, child._id)
    logger.info("Children.create", `Child ${child._id}`, `Family ${family._id}`, `User ${user._id}`)
    return serializeChild(child, family)
}

// Apply name, birthday, color and configuration patches to a child, then notify the child's devices.
export async function updateChildEntry(event: H3Event, context: AuthContext, child: Doc<ChildDocument>, input: {name?: string; birthYear?: number | null; birthMonth?: number | null; color?: string; config?: ChildConfigPatch}): Promise<ChildSummary> {
    const {family, user} = context
    if (input.config?.locationSchedules) {
        assertLocationSchedules(family)
    }
    const config = input.config ? applyConfigPatch(child.config, input.config) : child.config
    if (input.config?.schedules) {
        assertCustomSchedules(family, config.schedules.length)
    }
    const now = new Date()
    const nextBirthYear = input.birthYear === undefined ? child.birthYear : (input.birthYear ?? undefined)
    const nextBirthMonth = input.birthMonth === undefined ? child.birthMonth : (input.birthMonth ?? undefined)
    const birthdayChanged = nextBirthYear !== child.birthYear || nextBirthMonth !== child.birthMonth
    await updateChild(child._id, {
        name: input.name,
        ...(birthdayChanged ? {age: null, birthYear: input.birthYear, birthMonth: input.birthMonth} : {}),
        color: input.color,
        config,
        updatedAt: now
    })
    logger.info("Children.update", `Child ${child._id}`, `User ${user._id}`, [...(input.name ? ["name"] : []), ...(birthdayChanged ? ["birthday"] : []), ...(input.color ? ["color"] : []), ...Object.keys(input.config ?? {})].join(", "))
    if (input.config) {
        event.waitUntil(enqueueForChild(child._id, "sync"))
    }
    // The setting is already saved: a failed timeline write must not fail the request.
    if (config.privacyMode !== child.config.privacyMode) {
        try {
            await recordEvent(family._id, child._id, {type: "privacy_mode_changed", data: {enabled: config.privacyMode, by: user.displayName || user.email}})
        } catch (error: unknown) {
            logger.error("Children.update", `Child ${child._id}`, "Failed recording privacy mode change", error)
        }
    }
    const nextAge = birthdayChanged ? undefined : child.age
    return serializeChild({...child, name: input.name ?? child.name, age: nextAge, birthYear: nextBirthYear, birthMonth: nextBirthMonth, color: input.color ?? child.color, config, updatedAt: now}, family)
}

// Delete a child together with its devices, usage, commands, events, requests and notifications.
export async function deleteChildEntry(context: AuthContext, child: Doc<ChildDocument>): Promise<void> {
    const removedDevices = await deleteChildRecords(child._id)
    logger.info("Children.delete", `Child ${child._id}`, `User ${context.user._id}`, `${removedDevices} devices removed`)
}

// Grant extra screen time for today and notify the child's devices.
export async function grantExtraTime(event: H3Event, context: AuthContext, child: Doc<ChildDocument>, minutes: number): Promise<ChildSummary> {
    const {family, user} = context
    const presets = getSettings().screenTime.extraTimePresets
    if (!presets.includes(minutes)) {
        throw localizedError(400, "server.errors.extraTimePreset", {presets: presets.join(", ")})
    }
    const today = localDate(new Date(), family.timezone)
    await addExtraTime(family._id, child._id, today, minutes)
    await recordEvent(family._id, child._id, {type: "extra_time", data: {minutes, by: user.displayName || user.email}})
    logger.info("Children.extraTime", `Child ${child._id}`, `User ${user._id}`, `${minutes} minutes`)
    event.waitUntil(enqueueForChild(child._id, "extra_time", {minutes}))
    return serializeChild(child, family)
}

// Revoke today's extra screen time and ask the child's devices to sync their limits.
export async function revokeExtraTime(event: H3Event, context: AuthContext, child: Doc<ChildDocument>): Promise<ChildSummary> {
    const {family, user} = context
    const today = localDate(new Date(), family.timezone)
    if (await clearExtraTime(family._id, child._id, today)) {
        await clearPendingForChild(child._id, "extra_time")
        event.waitUntil(enqueueForChild(child._id, "sync"))
        // The allowance is already cleared: a failed timeline write must not fail the request.
        try {
            await recordEvent(family._id, child._id, {type: "extra_time_revoked", data: {by: user.displayName || user.email}})
        } catch (error: unknown) {
            logger.error("Children.revokeExtraTime", `Child ${child._id}`, "Failed recording extra time revocation", error)
        }
        logger.info("Children.revokeExtraTime", `Child ${child._id}`, `User ${user._id}`)
    }
    return serializeChild(child, family)
}
