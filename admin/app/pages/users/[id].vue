<script setup lang="ts">
/**
 * User detail: account, family (redacted unless a parent granted support access), subscription summary and
 * account actions. Every mutation answers the refreshed UserDetail, which replaces the page data.
 */
import {ArrowLeft, ArrowRight, EyeOff, FlaskConical, LogOut, ShieldCheck, ShieldOff, Trash2, Unplug} from "lucide-vue-next"
import type {UserDetail} from "../../../shared/contracts"

const route = useRoute()
const {$api} = useNuxtApp()
const id = computed(() => String(route.params.id))
const {data, status, error, refresh} = await useFetch<UserDetail>(() => `/api/users/${encodeURIComponent(id.value)}`, {$fetch: $api})
const loading = computed(() => status.value === "pending")
const {busy, notice, run} = useAction()
const {confirm} = useConfirm()
useHead({title: () => `${data.value?.user.email ?? "User"} · Saidatela Admin`})

const user = computed(() => data.value?.user)
const family = computed(() => data.value?.family)
const isOwner = computed(() => data.value?.role === "owner")
const otherParents = computed(() => (family.value?.members.length ?? 1) - 1)
const childLabel = (childId: string) => family.value?.children.find((child) => child.id === childId)?.label

/** Confirms, runs a mutation answering UserDetail and shows the page with the new state. */
async function act(key: string, path: string, question: {title: string; message: string; confirmLabel: string; danger?: boolean}, success: string) {
    if (!(await confirm(question))) return
    const result = await run(key, () => $api<UserDetail>(`/api/users/${encodeURIComponent(id.value)}${path}`, {method: "DELETE"}), success)
    if (result) data.value = result
}

const signOut = () =>
    act(
        "sessions",
        "/sessions",
        {title: "Sign out everywhere?", message: `Every active session of ${user.value?.email} ends now, on the web and in the apps. They can sign in again.`, confirmLabel: "Sign out everywhere"},
        "The user was signed out everywhere."
    )
const revokeMcp = () =>
    act("mcp", "/mcp-connections", {title: "Revoke MCP connections?", message: "Every connected AI assistant loses access to this account and has to be authorized again.", confirmLabel: "Revoke connections", danger: true}, "MCP connections revoked.")
const endSupport = () => act("support", "/support-access", {title: "End support access?", message: "Family data is hidden again unless another parent of the family allows support access.", confirmLabel: "End support access"}, "Support access ended.")

async function remove() {
    const current = user.value
    if (!current) return
    const ok = await confirm({
        title: "Delete this account?",
        message: isOwner.value
            ? "This user owns the family: the account, the family, all its children, devices and history are permanently deleted. This cannot be undone."
            : "The account is permanently deleted and removed from the family. The family itself is kept. This cannot be undone.",
        confirmLabel: "Delete account",
        danger: true,
        typeToConfirm: current.email
    })
    if (!ok) return
    const done = await run("delete", () => $api(`/api/users/${encodeURIComponent(current.id)}`, {method: "DELETE", body: {confirmEmail: current.email}}).then(() => true))
    if (done) await navigateTo("/users")
}
</script>

<template>
    <NuxtLink to="/users" class="back-link"><ArrowLeft :size="16" aria-hidden="true" />Users</NuxtLink>
    <p v-if="error" class="notice error" role="alert">{{ errorStatus(error) === 404 ? "This user does not exist or was deleted." : errorLabel(error) }}</p>
    <p v-if="loading && !data" class="state" role="status">Loading user…</p>

    <template v-if="data && user && family">
        <div class="page-heading">
            <div class="person">
                <UserAvatar :email="user.email" :name="user.displayName" :url="user.avatarUrl" large />
                <div>
                    <p class="eyebrow">{{ isOwner ? "Family owner" : "Family member" }}<ReviewBadge v-if="data.subscription.review" class="review" /></p>
                    <h1>{{ user.displayName || user.email }}</h1>
                    <p class="muted mono">{{ user.email }}</p>
                </div>
            </div>
        </div>

        <NoticeBar :notice="notice" />

        <p v-if="data.subscription.review" class="notice warning">
            <FlaskConical :size="18" aria-hidden="true" /><span
                >App store review family. Store reviewers sign in as its owner from the review email domains and pair test devices with the review pairing code. Its Max plan is complimentary, not billed and left out of the subscription stats.
                <template v-if="isOwner">Its owner can't be deleted while that plan is active: to turn review access off, clear the review settings (an empty review.familyId).</template
                ><template v-else>Deleting this user only removes this parent: the review family and review access stay.</template></span
            >
        </p>

        <div v-if="family.supportAccess" class="notice success privacy">
            <ShieldCheck :size="20" aria-hidden="true" />
            <p>
                Support access granted by <strong>{{ family.supportAccess.grantedByEmail }}</strong> on <DateLabel :value="family.supportAccess.grantedAt" />, ends <DateLabel :value="family.supportAccess.expiresAt" />. Viewing family data is recorded
                in the audit log.
            </p>
        </div>
        <div v-else class="notice neutral privacy">
            <EyeOff :size="20" aria-hidden="true" />
            <p>Family data is hidden. No parent of this family has allowed support access. Children and devices are shown as numbered placeholders.</p>
        </div>

        <div class="grid two">
            <section class="card" aria-labelledby="account-title">
                <div class="card-heading"><h2 id="account-title">Account</h2></div>
                <dl class="details">
                    <dt>Email</dt>
                    <dd class="mono">{{ user.email }}</dd>
                    <dt>Name</dt>
                    <dd>{{ user.displayName || "—" }}</dd>
                    <dt>User id</dt>
                    <dd class="mono">{{ user.id }}</dd>
                    <dt>Sign-in</dt>
                    <dd>
                        <span class="badges"
                            ><span v-for="provider in user.providers" :key="provider" class="badge outline">{{ stateLabel(provider) }}</span
                            ><span v-if="!user.providers.length" class="muted">—</span></span
                        >
                    </dd>
                    <dt>Locale</dt>
                    <dd>{{ user.locale || "—" }}</dd>
                    <dt>Units</dt>
                    <dd>{{ stateLabel(user.measurementSystem) }}</dd>
                    <dt>Created</dt>
                    <dd><DateLabel :value="user.createdAt" /></dd>
                    <dt>Updated</dt>
                    <dd><DateLabel :value="user.updatedAt" /></dd>
                    <dt>Last login</dt>
                    <dd><DateLabel :value="user.lastLoginAt" empty="Never" /></dd>
                    <dt>Active sessions</dt>
                    <dd class="num">{{ formatNumber(data.activeSessions) }}</dd>
                    <dt>Own support consent</dt>
                    <dd>
                        <template v-if="user.supportAccess">Until <DateLabel :value="user.supportAccess.expiresAt" /></template><span v-else class="muted">Not granted</span>
                    </dd>
                </dl>
                <h3 class="subheading">MCP connections</h3>
                <ul v-if="data.mcpConnections.length" class="list-plain">
                    <li v-for="connection in data.mcpConnections" :key="connection.id">
                        <strong>{{ connection.clientName }}</strong>
                        <span class="muted small">Connected <DateLabel :value="connection.createdAt" date-only /> · last used <DateLabel :value="connection.lastUsedAt" relative empty="never" /></span>
                    </li>
                </ul>
                <p v-else class="muted small">No AI assistant is connected.</p>
            </section>

            <div class="stack">
                <section class="card" aria-labelledby="subscription-title">
                    <div class="card-heading">
                        <h2 id="subscription-title">Subscription</h2>
                        <NuxtLink :to="`/subscriptions/${data.subscription.familyId}`" class="text-link small">Manage<ArrowRight :size="14" aria-hidden="true" /></NuxtLink>
                    </div>
                    <dl class="details">
                        <dt>Effective plan</dt>
                        <dd><PlanBadge :plan="data.subscription.effectivePlan" /></dd>
                        <dt>Paid plan</dt>
                        <dd><PlanBadge :plan="data.subscription.plan" /></dd>
                        <dt>Status</dt>
                        <dd><StatusBadge :status="data.subscription.status" empty="Never subscribed" /></dd>
                        <dt>Period end</dt>
                        <dd><DateLabel :value="data.subscription.periodEnd" /></dd>
                        <template v-if="data.subscription.promoEndsAt">
                            <dt>Promo</dt>
                            <dd>{{ data.subscription.promoActive ? "Running until" : "Ended" }} <DateLabel :value="data.subscription.promoEndsAt" /></dd>
                        </template>
                        <dt>Yearly</dt>
                        <dd class="num">{{ formatEur(data.subscription.yearlyEur) }}</dd>
                    </dl>
                </section>

                <section class="card" aria-labelledby="actions-title">
                    <div class="card-heading"><h2 id="actions-title">Actions</h2></div>
                    <div class="action-list">
                        <button type="button" class="button" :disabled="!!busy" @click="signOut"><LogOut :size="16" aria-hidden="true" />{{ busy === "sessions" ? "Signing out…" : "Sign out everywhere" }}</button>
                        <button v-if="data.mcpConnections.length" type="button" class="button" :disabled="!!busy" @click="revokeMcp">
                            <Unplug :size="16" aria-hidden="true" />{{ busy === "mcp" ? "Revoking…" : `Revoke MCP connections (${data.mcpConnections.length})` }}
                        </button>
                        <button v-if="user.supportAccess" type="button" class="button" :disabled="!!busy" @click="endSupport"><ShieldOff :size="16" aria-hidden="true" />{{ busy === "support" ? "Ending…" : "End support access" }}</button>
                    </div>
                </section>
            </div>
        </div>

        <section class="card family" aria-labelledby="family-title">
            <div class="card-heading">
                <h2 id="family-title">{{ family.name ?? "Family" }}</h2>
                <span class="muted small">Created <DateLabel :value="family.createdAt" date-only /> · {{ family.timezone }}</span>
            </div>
            <div class="grid two">
                <div>
                    <h3>Parents</h3>
                    <ul class="list-plain">
                        <li v-for="member in family.members" :key="member.id">
                            <NuxtLink v-if="member.id !== user.id" :to="`/users/${member.id}`" class="text-link">{{ member.displayName || member.email }}</NuxtLink>
                            <strong v-else>{{ member.displayName || member.email }} <span class="muted small">(this user)</span></strong>
                            <span class="badge" :class="member.role === 'owner' ? 'ink' : 'outline'">{{ stateLabel(member.role) }}</span>
                            <span class="muted small">Last login <DateLabel :value="member.lastLoginAt" relative empty="never" /></span>
                        </li>
                    </ul>
                    <p class="muted small">{{ family.pendingInvites ? `${family.pendingInvites} pending invite${family.pendingInvites === 1 ? "" : "s"}` : "No pending invites" }}</p>
                </div>
                <div>
                    <h3>Children</h3>
                    <ul v-if="family.children.length" class="list-plain">
                        <li v-for="child in family.children" :key="child.id">
                            <span v-if="child.color" class="child-dot" :style="{background: child.color}" aria-hidden="true"></span>
                            <strong>{{ child.label }}</strong>
                            <span v-if="child.age != null" class="muted small">{{ child.age }} years</span>
                            <span class="muted small">{{ child.devices }} device{{ child.devices === 1 ? "" : "s" }}</span>
                        </li>
                    </ul>
                    <p v-else class="muted small">No children added yet.</p>
                </div>
            </div>

            <h3 class="subheading">Devices</h3>
            <div v-if="family.devices.length" class="table-scroll devices">
                <table class="table responsive">
                    <thead>
                        <tr>
                            <th scope="col">Device</th>
                            <th scope="col">Child</th>
                            <th scope="col">Platform</th>
                            <th scope="col">Model / OS</th>
                            <th scope="col">App</th>
                            <th scope="col">Status</th>
                            <th scope="col">Protection</th>
                            <th scope="col">Push</th>
                            <th scope="col">Paired</th>
                            <template v-if="family.supportAccess">
                                <th scope="col">Last seen</th>
                                <th scope="col">Last location</th>
                                <th scope="col">Apps</th>
                            </template>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="device in family.devices" :key="device.id">
                            <td class="lead words">
                                <span class="device-name"
                                    ><span class="dot" :class="{online: device.online}" :title="device.online ? 'Online' : 'Offline'"></span><strong>{{ device.label }}</strong
                                    ><span class="sr-only">{{ device.online ? "online" : "offline" }}</span></span
                                >
                            </td>
                            <td data-label="Child" class="words">{{ device.childLabel || childLabel(device.childId) || "—" }}</td>
                            <td data-label="Platform" class="nowrap">
                                <span class="device-name"><component :is="platformIcons[device.platform]" :size="16" aria-hidden="true" />{{ platformNames[device.platform] ?? device.platform }}</span>
                            </td>
                            <td data-label="Model / OS">
                                {{ device.model || "—" }}<span v-if="device.osVersion" class="secondary">{{ device.osVersion }}</span>
                            </td>
                            <td data-label="App" class="mono nowrap">{{ device.appVersion || "—" }}</td>
                            <td data-label="Status" class="nowrap"><StatusBadge :status="device.status" /></td>
                            <td data-label="Protection" class="nowrap">
                                <span class="badge" :class="device.protectionActive ? 'good' : 'warn'">{{ device.protectionActive ? "Active" : "Inactive" }}</span>
                            </td>
                            <td data-label="Push" class="nowrap">{{ device.pushReady ? "Ready" : "Not ready" }}</td>
                            <td data-label="Paired" class="nowrap"><DateLabel :value="device.pairedAt" date-only /></td>
                            <template v-if="family.supportAccess">
                                <td data-label="Last seen" class="nowrap"><DateLabel :value="device.lastSeenAt" relative /></td>
                                <td data-label="Last location" class="wide words">
                                    {{ device.lastLocationAddress || "—" }}<span v-if="device.lastLocationAt" class="secondary"><DateLabel :value="device.lastLocationAt" relative /></span>
                                </td>
                                <td data-label="Apps" class="num">{{ device.installedApps != null ? formatNumber(device.installedApps) : "—" }}</td>
                            </template>
                        </tr>
                    </tbody>
                </table>
            </div>
            <p v-else class="muted small">No devices paired yet.</p>

            <template v-if="family.events.length">
                <h3 class="subheading">Recent activity</h3>
                <ol class="list-plain timeline">
                    <li v-for="event in family.events" :key="event.id">
                        <span class="muted small"><DateLabel :value="event.at" /></span>
                        <strong>{{ stateLabel(event.type) }}</strong>
                        <span class="small"
                            >{{ event.childLabel }}<template v-if="event.deviceLabel"> · {{ event.deviceLabel }}</template></span
                        >
                    </li>
                </ol>
            </template>
        </section>

        <section class="card danger-zone" aria-labelledby="danger-title">
            <div class="card-heading"><h2 id="danger-title">Danger zone</h2></div>
            <p class="small">
                <template v-if="isOwner"
                    >This user owns the family. Deleting the account also deletes the family with all its children, devices and history. Owners can't be deleted while other parents are in the family or the subscription renews; cancel it
                    first.</template
                >
                <template v-else>Deleting removes this parent from the family and erases the account. The family, children and devices stay.</template>
            </p>
            <p v-if="isOwner && (otherParents > 0 || data.subscription.canCancel || data.subscription.review)" class="notice warning">
                <span
                    ><template v-if="otherParents > 0">{{ otherParents }} other parent{{ otherParents === 1 ? " is" : "s are" }} in this family. </template><template v-if="data.subscription.canCancel">The subscription still renews. </template
                    ><template v-else-if="data.subscription.review">The review family's complimentary plan counts as an active subscription and can't be cancelled here. </template>The server will refuse the deletion.</span
                >
            </p>
            <button type="button" class="button danger" :disabled="!!busy" @click="remove"><Trash2 :size="16" aria-hidden="true" />{{ busy === "delete" ? "Deleting…" : "Delete account" }}</button>
        </section>
    </template>
    <button v-if="error && !data" type="button" class="button" @click="refresh()">Retry</button>
</template>

<style scoped>
/* The review badge sits in the uppercase mono eyebrow: keep the badge's own type. */
.review {
    font-family: var(--font-sans);
    text-transform: none;
    letter-spacing: normal;
}
.privacy p {
    margin: 0;
}
.stack {
    display: grid;
    gap: 16px;
    align-content: start;
}
.stack > .card + .card {
    margin-top: 0;
}
.family,
.danger-zone {
    margin-top: 16px;
}
.subheading {
    margin-top: 20px;
}
.action-list {
    display: grid;
    gap: 8px;
}
.action-list .button {
    justify-content: flex-start;
}
.child-dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    flex: none;
}
.device-name {
    display: inline-flex;
    align-items: center;
    gap: 8px;
}
.devices {
    border: 1px solid var(--line);
    border-radius: var(--radius-small);
}
.timeline li {
    flex-wrap: wrap;
}
.danger-zone {
    border-color: color-mix(in srgb, var(--danger) 35%, transparent);
}
.danger-zone h2 {
    color: var(--danger);
}
</style>
