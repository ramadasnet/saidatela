// Build the family payload shown on the dashboard family page.
import type {FamilySummary} from "~~/shared/types/api"
import type {FamilyDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {countChildren, hasPairedDevicesOverLimit, listInvites, listUsersByFamily} from "../../data/records"
import {getSettings} from "../../utils/settings"
import {effectivePlan, paidPlan, planLimits} from "./entitlement"

// Load members, invites and counts for a family.
export async function serializeFamily(family: Doc<FamilyDocument>): Promise<FamilySummary> {
    const now = new Date()
    const limits = planLimits(family)
    const [members, invites, children, devicesOverLimit] = await Promise.all([listUsersByFamily(family._id), listInvites(family._id, now), countChildren(family._id), hasPairedDevicesOverLimit(family._id, limits.devicesPerChild)])
    const plan = effectivePlan(family)
    return {
        id: family._id,
        name: family.name,
        timezone: family.timezone,
        plan,
        limits,
        subscriptionStatus: family.stripeSubscriptionStatus,
        planPeriodEnd: family.planPeriodEnd?.toISOString(),
        promoEndsAt: plan !== paidPlan(family) ? getSettings().promo.endsAt : undefined,
        members: members.map((member) => ({id: member._id, email: member.email, displayName: member.displayName, avatarUrl: member.avatarUrl, isOwner: family.ownerUserId === member._id})),
        invites: invites.map((invite) => ({id: invite._id, email: invite.email, expiresAt: invite.expiresAt.toISOString()})),
        usage: {children, parents: members.length, devicesOverLimit}
    }
}
