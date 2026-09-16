// Build the family payload shown on the dashboard family page.
import type {ObjectId} from "mongodb"
import type {FamilySummary} from "~~/shared/types/api"
import type {FamilyDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {effectivePlan, planLimits} from "./entitlement"

// Load members, invites and counts for a family.
export async function serializeFamily(family: FamilyDocument & {_id: ObjectId}): Promise<FamilySummary> {
    const db = await collections()
    const now = new Date()
    const [members, invites, children] = await Promise.all([
        db.users.find({familyId: family._id}).sort({createdAt: 1}).toArray(),
        db.familyInvites
            .find({familyId: family._id, expiresAt: {$gt: now}})
            .sort({createdAt: 1})
            .toArray(),
        db.children.countDocuments({familyId: family._id})
    ])
    return {
        id: family._id.toHexString(),
        name: family.name,
        timezone: family.timezone,
        plan: effectivePlan(family),
        limits: planLimits(family),
        subscriptionStatus: family.stripeSubscriptionStatus,
        planPeriodEnd: family.planPeriodEnd?.toISOString(),
        members: members.map((member) => ({id: member._id!.toHexString(), email: member.email, displayName: member.displayName, avatarUrl: member.avatarUrl, isOwner: family.ownerUserId.equals(member._id!)})),
        invites: invites.map((invite) => ({id: invite._id!.toHexString(), email: invite.email, expiresAt: invite.expiresAt.toISOString()})),
        usage: {children, parents: members.length}
    }
}
