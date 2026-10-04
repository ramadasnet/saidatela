// Create parent accounts and families, and handle invitations between linked parents.
import {ObjectId} from "mongodb"
import type {AuthProvider, FamilyDocument, UserDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import type {OAuthProfile} from "../auth/providers"
import {addNotification} from "../notifications/notify"
import {planLimits} from "./entitlement"

export interface LoginIdentity {
    email: string
    displayName?: string
    avatarUrl?: string
    provider?: {provider: AuthProvider; externalId: string}
}

// Turn an OAuth profile into the identity used to find or create a user.
export function identityFromProfile(provider: AuthProvider, profile: OAuthProfile): LoginIdentity {
    if (!profile.email || !profile.emailVerified) {
        throw createError({statusCode: 400, statusMessage: "Your account does not have a verified email address"})
    }
    return {email: profile.email.trim().toLowerCase(), displayName: profile.displayName, avatarUrl: profile.avatarUrl, provider: {provider, externalId: profile.id}}
}

// Create a new family owned by a user id (the user document is inserted afterwards).
async function createFamily(ownerUserId: ObjectId, name: string): Promise<ObjectId> {
    const db = await collections()
    const now = new Date()
    const result = await db.families.insertOne({
        name,
        ownerUserId,
        timezone: getSettings().app.defaultTimezone,
        plan: "free",
        createdAt: now,
        updatedAt: now
    })
    logger.info("Family.create", `Family ${result.insertedId.toHexString()}`, `Owner ${ownerUserId.toHexString()}`)
    return result.insertedId
}

// Find the user by provider id or email, or create a user with a brand new family.
export async function findOrCreateUser(identity: LoginIdentity): Promise<UserDocument & {_id: ObjectId}> {
    const db = await collections()
    const now = new Date()
    const byProvider = identity.provider ? await db.users.findOne({providers: {$elemMatch: identity.provider}}) : null
    const existing = byProvider ?? (await db.users.findOne({email: identity.email}))
    if (existing) {
        const providers = existing.providers ?? []
        const addProvider = identity.provider && !providers.some((entry) => entry.provider === identity.provider!.provider && entry.externalId === identity.provider!.externalId)
        await db.users.updateOne(
            {_id: existing._id},
            {
                $set: {
                    displayName: identity.displayName || existing.displayName,
                    avatarUrl: identity.avatarUrl || existing.avatarUrl,
                    updatedAt: now
                },
                ...(addProvider ? {$push: {providers: identity.provider!}} : {})
            }
        )
        logger.info("Account.login", `User ${existing._id!.toHexString()}`, identity.provider?.provider ?? "magic-link")
        return existing as UserDocument & {_id: ObjectId}
    }
    const userId = new ObjectId()
    const familyName = identity.displayName ? `${identity.displayName.split(" ")[0]}'s family` : "My family"
    const familyId = await createFamily(userId, familyName)
    const user: UserDocument = {
        _id: userId,
        email: identity.email,
        displayName: identity.displayName,
        avatarUrl: identity.avatarUrl,
        familyId,
        providers: identity.provider ? [identity.provider] : [],
        preferences: {mcpEnabled: false},
        createdAt: now,
        updatedAt: now
    }
    await db.users.insertOne(user)
    logger.info("Account.create", `User ${userId.toHexString()}`, `Family ${familyId.toHexString()}`, identity.provider?.provider ?? "magic-link")
    return user as UserDocument & {_id: ObjectId}
}

// Invite another parent by email. Enforces the plan limit on linked parent accounts.
export async function createInvite(family: FamilyDocument & {_id: ObjectId}, invitedBy: ObjectId, email: string, token: string): Promise<void> {
    const db = await collections()
    const normalized = email.trim().toLowerCase()
    const limits = planLimits(family)
    const now = new Date()
    const [members, pending] = await Promise.all([db.users.countDocuments({familyId: family._id}), db.familyInvites.countDocuments({familyId: family._id, expiresAt: {$gt: now}})])
    if (members + pending >= limits.parents) {
        throw createError({statusCode: 403, statusMessage: `Your ${limits.name} plan allows ${limits.parents} parent account${limits.parents === 1 ? "" : "s"}`})
    }
    const alreadyMember = await db.users.findOne({email: normalized, familyId: family._id})
    if (alreadyMember) {
        throw createError({statusCode: 409, statusMessage: "This parent is already part of your family"})
    }
    await db.familyInvites.deleteMany({familyId: family._id, email: normalized})
    await db.familyInvites.insertOne({
        familyId: family._id,
        email: normalized,
        tokenHash: hashSecret(token),
        invitedByUserId: invitedBy,
        createdAt: now,
        expiresAt: new Date(now.getTime() + getSettings().auth.inviteDays * 24 * 60 * 60 * 1000)
    })
    logger.info("Family.invite", `Family ${family._id.toHexString()}`, `Invited ${normalized}`)
}

// Move an authenticated user into the family that invited them.
export async function acceptInvite(user: UserDocument & {_id: ObjectId}, token: string): Promise<ObjectId> {
    const db = await collections()
    const invite = await db.familyInvites.findOne({tokenHash: hashSecret(token), expiresAt: {$gt: new Date()}})
    if (!invite) {
        throw createError({statusCode: 400, statusMessage: "This invitation is invalid or has expired"})
    }
    if (invite.email !== user.email) {
        throw createError({statusCode: 403, statusMessage: `This invitation was sent to ${invite.email}`})
    }
    if (invite.familyId.equals(user.familyId)) {
        await db.familyInvites.deleteOne({_id: invite._id})
        return invite.familyId
    }
    const target = await db.families.findOne({_id: invite.familyId})
    if (!target) {
        throw createError({statusCode: 400, statusMessage: "The inviting family no longer exists"})
    }
    const members = await db.users.countDocuments({familyId: target._id})
    if (members >= planLimits(target).parents) {
        throw createError({statusCode: 403, statusMessage: "The inviting family has reached its parent account limit"})
    }
    // The user can only leave a family that has nothing in it, otherwise data would be orphaned.
    const [ownFamilyMembers, ownChildren] = await Promise.all([db.users.countDocuments({familyId: user.familyId}), db.children.countDocuments({familyId: user.familyId})])
    if (ownFamilyMembers > 1 || ownChildren > 0) {
        throw createError({statusCode: 409, statusMessage: "Remove your children and other parents from your current family before joining another one"})
    }
    const now = new Date()
    await db.users.updateOne({_id: user._id}, {$set: {familyId: target._id, updatedAt: now}})
    await db.families.deleteOne({_id: user.familyId, ownerUserId: user._id})
    await db.familyInvites.deleteOne({_id: invite._id})
    await addNotification(target._id!, {type: "member_joined", title: "Parent joined", message: `${user.displayName || user.email} joined your family`})
    logger.info("Family.acceptInvite", `User ${user._id.toHexString()}`, `Joined family ${target._id!.toHexString()}`)
    return target._id!
}

// Remove a linked parent from the family and give them an empty family of their own.
export async function removeMember(family: FamilyDocument & {_id: ObjectId}, memberId: ObjectId): Promise<void> {
    const db = await collections()
    if (family.ownerUserId.equals(memberId)) {
        throw createError({statusCode: 400, statusMessage: "The family owner cannot be removed"})
    }
    const member = await db.users.findOne({_id: memberId, familyId: family._id})
    if (!member) {
        throw createError({statusCode: 404, statusMessage: "Parent not found in this family"})
    }
    const familyId = await createFamily(memberId, member.displayName ? `${member.displayName.split(" ")[0]}'s family` : "My family")
    await db.users.updateOne({_id: memberId}, {$set: {familyId, updatedAt: new Date()}})
    await db.sessions.deleteMany({userId: memberId})
    logger.info("Family.removeMember", `Family ${family._id.toHexString()}`, `Removed ${memberId.toHexString()}`)
}
