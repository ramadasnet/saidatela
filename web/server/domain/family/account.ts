// Create parent accounts and families, and handle invitations between linked parents.
import type {H3Event} from "h3"
import {isValidTimezone} from "~~/shared/time"
import type {AuthProvider, FamilyDocument, UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {
    countChildren,
    countPendingInvites,
    countUsers,
    deleteInvite,
    deleteInvitesForEmail,
    deleteMcpConnectionsForUser,
    deleteOwnedFamily,
    deleteSessionsForUser,
    findFamilyMemberByEmail,
    findUserByEmail,
    findUserByProvider,
    findUserInFamily,
    getFamily,
    getInviteByTokenHash,
    insertFamily,
    insertInvite,
    insertUser,
    setUserFamily,
    updateUserProfile
} from "../../data/records"
import {hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import type {OAuthProfile} from "../auth/providers"
import {addNotification} from "../notifications/notify"
import {planLimits, signupPromo} from "./entitlement"
import {reviewGuardian} from "./review"
import {localizedError} from "../../utils/i18n"

// Subscription statuses that never charge again, so a family holding one can be deleted.
const endedSubscriptionStatuses = ["canceled", "incomplete_expired", "scheduled_cancel"]

export interface LoginIdentity {
    email: string
    displayName?: string
    avatarUrl?: string
    provider?: {provider: AuthProvider; externalId: string}
}

// Turn an OAuth profile into the identity used to find or create a user.
export function identityFromProfile(provider: AuthProvider, profile: OAuthProfile): LoginIdentity {
    if (!profile.email || !profile.emailVerified) {
        throw localizedError(400, "server.errors.noVerifiedEmail")
    }
    return {email: profile.email.trim().toLowerCase(), displayName: profile.displayName, avatarUrl: profile.avatarUrl, provider: {provider, externalId: profile.id}}
}

// Timezone for a new family: the browser's zone, else Cloudflare's IP based `cf-timezone` header, else UTC.
export function signupTimezone(event: H3Event, browserTimezone?: string): string {
    const candidates = [browserTimezone, getHeader(event, "cf-timezone")]
    return candidates.find((zone): zone is string => !!zone && isValidTimezone(zone)) ?? "UTC"
}

// Create a new family owned by a user id (the user document is inserted afterwards).
async function createFamily(ownerUserId: string, name: string, timezone: string): Promise<string> {
    const now = new Date()
    const id = createId()
    const promo = signupPromo(now)
    await insertFamily({_id: id, name, ownerUserId, timezone, plan: "free", promoEndsAt: promo ? new Date(promo.endsAt) : undefined, createdAt: now, updatedAt: now})
    logger.info("Family.create", `Family ${id}`, `Owner ${ownerUserId}`)
    return id
}

// Find the user by provider id or email, map reviewer domains to the review family owner, or create a
// user with a brand new family in `timezone`.
export async function findOrCreateUser(identity: LoginIdentity, timezone: string): Promise<Doc<UserDocument>> {
    const now = new Date()
    const byProvider = identity.provider ? await findUserByProvider(identity.provider.provider, identity.provider.externalId) : null
    const existing = byProvider ?? (await findUserByEmail(identity.email))
    if (existing) {
        const providers = existing.providers ?? []
        const addProvider = identity.provider && !providers.some((entry) => entry.provider === identity.provider!.provider && entry.externalId === identity.provider!.externalId)
        await updateUserProfile(existing._id, identity.displayName || existing.displayName || null, identity.avatarUrl || existing.avatarUrl || null, addProvider && identity.provider ? JSON.stringify(identity.provider) : null, now)
        logger.info("Account.login", `User ${existing._id}`, identity.provider?.provider ?? "magic-link")
        return existing
    }
    // App store reviewers sign in as the review family owner instead of registering.
    const reviewer = await reviewGuardian(identity.email)
    if (reviewer) {
        return reviewer
    }
    const userId = createId()
    const familyName = identity.displayName ? `${identity.displayName.split(" ")[0]}'s family` : "My family"
    const familyId = await createFamily(userId, familyName, timezone)
    const user: Doc<UserDocument> = {
        _id: userId,
        email: identity.email,
        displayName: identity.displayName,
        avatarUrl: identity.avatarUrl,
        familyId,
        providers: identity.provider ? [identity.provider] : [],
        preferences: {},
        createdAt: now,
        updatedAt: now
    }
    await insertUser(user)
    logger.info("Account.create", `User ${userId}`, `Family ${familyId}`, identity.provider?.provider ?? "magic-link")
    return user
}

// Invite another parent by email. Enforces the plan limit on linked parent accounts.
export async function createInvite(family: Doc<FamilyDocument>, invitedBy: string, email: string, token: string): Promise<void> {
    const normalized = email.trim().toLowerCase()
    const limits = planLimits(family)
    const now = new Date()
    const [members, pending] = await Promise.all([countUsers(family._id), countPendingInvites(family._id, now)])
    if (members + pending >= limits.parents) {
        throw localizedError(403, "server.errors.parentLimit", {plan: limits.name, count: limits.parents})
    }
    const alreadyMember = await findFamilyMemberByEmail(normalized, family._id)
    if (alreadyMember) {
        throw localizedError(409, "server.errors.alreadyMember")
    }
    await deleteInvitesForEmail(family._id, normalized)
    await insertInvite({_id: createId(), familyId: family._id, email: normalized, tokenHash: hashSecret(token), invitedByUserId: invitedBy, createdAt: now, expiresAt: new Date(now.getTime() + getSettings().auth.inviteDays * 24 * 60 * 60 * 1000)})
    logger.info("Family.invite", `Family ${family._id}`, `Invited ${normalized}`)
}

// Move an authenticated user into the family that invited them.
export async function acceptInvite(user: Doc<UserDocument>, token: string): Promise<string> {
    const invite = await getInviteByTokenHash(hashSecret(token), new Date())
    if (!invite) {
        throw localizedError(400, "server.errors.inviteInvalid")
    }
    if (invite.email !== user.email) {
        throw localizedError(403, "server.errors.inviteWrongEmail", {email: invite.email})
    }
    if (invite.familyId === user.familyId) {
        await deleteInvite(invite._id)
        return invite.familyId
    }
    const target = await getFamily(invite.familyId)
    if (!target) {
        throw localizedError(400, "server.errors.inviteFamilyGone")
    }
    const members = await countUsers(target._id)
    if (members >= planLimits(target).parents) {
        throw localizedError(403, "server.errors.inviteFamilyFull")
    }
    // The user can only leave a family that has nothing in it, otherwise data would be orphaned.
    const [ownFamilyMembers, ownChildren, ownFamily] = await Promise.all([countUsers(user.familyId), countChildren(user.familyId), getFamily(user.familyId)])
    if (ownFamilyMembers > 1 || ownChildren > 0) {
        throw localizedError(409, "server.errors.leaveFamilyFirst")
    }
    // Any subscription that can still charge blocks the move; a scheduled cancellation or an ended subscription does not.
    if (ownFamily?.stripeSubscriptionId && !endedSubscriptionStatuses.includes(ownFamily.stripeSubscriptionStatus ?? "")) {
        throw localizedError(409, "server.errors.cancelSubscriptionFirst")
    }
    const now = new Date()
    if (!(await setUserFamily(user._id, target._id, now))) {
        throw localizedError(400, "server.errors.inviteFamilyGone")
    }
    // MCP approvals were given for the previous family.
    await deleteMcpConnectionsForUser(user._id)
    await deleteOwnedFamily(user.familyId, user._id, endedSubscriptionStatuses)
    await deleteInvite(invite._id)
    await addNotification(target._id, {type: "member_joined", title: "server.notifications.memberJoined.title", message: "server.notifications.memberJoined.message", params: {name: user.displayName || user.email}})
    logger.info("Family.acceptInvite", `User ${user._id}`, `Joined family ${target._id}`)
    return target._id
}

// Remove a linked parent from the family and give them an empty family of their own.
export async function removeMember(family: Doc<FamilyDocument>, memberId: string): Promise<void> {
    if (family.ownerUserId === memberId) {
        throw localizedError(400, "server.errors.ownerCannotBeRemoved")
    }
    const member = await findUserInFamily(memberId, family._id)
    if (!member) {
        throw localizedError(404, "server.errors.parentNotFound")
    }
    const familyId = await createFamily(memberId, member.displayName ? `${member.displayName.split(" ")[0]}'s family` : "My family", family.timezone)
    if (!(await setUserFamily(memberId, familyId, new Date()))) {
        await deleteOwnedFamily(familyId, memberId, endedSubscriptionStatuses)
        throw localizedError(404, "server.errors.parentNotFound")
    }
    await deleteSessionsForUser(memberId)
    await deleteMcpConnectionsForUser(memberId)
    logger.info("Family.removeMember", `Family ${family._id}`, `Removed ${memberId}`)
}
