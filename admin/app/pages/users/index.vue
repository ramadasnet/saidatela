<script setup lang="ts">
// User directory with search and filters kept in the URL (e.g. /users?plan=max&support=granted).
import {LifeBuoy, RefreshCw, Search, X} from "lucide-vue-next"
import type {UserList} from "../../../shared/contracts"

useHead({title: "Users · Saidatela Admin"})
const {$api} = useNuxtApp()
const {filters, apiQuery, update} = useListQuery(["search", "plan", "role", "support"] as const)
const {data, status, error, refresh} = await useFetch<UserList>("/api/users", {query: apiQuery, $fetch: $api})
const loading = computed(() => status.value === "pending")

const search = ref(filters.value.search)
watch(
    () => filters.value.search,
    (value) => (search.value = value)
)
const filtered = computed(() => Object.values(filters.value).some(Boolean))
</script>

<template>
    <div class="page-heading">
        <div>
            <p class="eyebrow">Accounts</p>
            <h1>Users</h1>
            <p class="muted small" aria-live="polite">{{ data ? `${formatNumber(data.total)} ${filtered ? "matching" : ""} users` : "Loading…" }}</p>
        </div>
        <button type="button" class="icon-button" title="Refresh users" aria-label="Refresh users" :disabled="loading" @click="refresh()"><RefreshCw :size="18" :class="{spin: loading}" aria-hidden="true" /></button>
    </div>

    <div class="toolbar">
        <form class="search-field" role="search" @submit.prevent="update({search: search.trim()})">
            <label for="user-search" class="sr-only">Search users by email, name or id</label>
            <input id="user-search" v-model="search" class="input" type="search" placeholder="Email, name or user id" autocomplete="off" />
            <button type="submit" class="icon-button" title="Search" aria-label="Search"><Search :size="18" aria-hidden="true" /></button>
        </form>
        <div class="filters">
            <label class="field">
                <span class="sr-only">Plan</span>
                <select class="select" :value="filters.plan" @change="update({plan: ($event.target as HTMLSelectElement).value})">
                    <option value="">All plans</option>
                    <option v-for="plan in planIds" :key="plan" :value="plan">{{ planNames[plan] }}</option>
                </select>
            </label>
            <label class="field">
                <span class="sr-only">Role</span>
                <select class="select" :value="filters.role" @change="update({role: ($event.target as HTMLSelectElement).value})">
                    <option value="">All roles</option>
                    <option value="owner">Owners</option>
                    <option value="member">Members</option>
                </select>
            </label>
            <label class="field">
                <span class="sr-only">Support access</span>
                <select class="select" :value="filters.support" @change="update({support: ($event.target as HTMLSelectElement).value})">
                    <option value="">Any support access</option>
                    <option value="granted">Support access granted</option>
                </select>
            </label>
            <button v-if="filtered" type="button" class="button" @click="update({search: '', plan: '', role: '', support: ''})"><X :size="16" aria-hidden="true" />Clear</button>
        </div>
    </div>

    <p v-if="error" class="notice error" role="alert">{{ errorLabel(error) }}</p>

    <section class="card table-card" :class="{loading}" aria-label="Users">
        <div class="table-scroll">
            <table class="table responsive">
                <thead>
                    <tr>
                        <th scope="col">User</th>
                        <th scope="col">Role</th>
                        <th scope="col">Plan</th>
                        <th scope="col">Sign-in</th>
                        <th scope="col">Children</th>
                        <th scope="col">Devices</th>
                        <th scope="col">Support</th>
                        <th scope="col">Created</th>
                        <th scope="col">Last login</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="user in data?.items" :key="user.id">
                        <td class="lead">
                            <div class="person">
                                <UserAvatar :email="user.email" :name="user.displayName" :url="user.avatarUrl" />
                                <div>
                                    <NuxtLink :to="`/users/${user.id}`" class="row-link">{{ user.displayName || user.email }}</NuxtLink>
                                    <span v-if="user.displayName" class="secondary">{{ user.email }}</span>
                                    <ReviewBadge v-if="user.review" class="review" />
                                </div>
                            </div>
                        </td>
                        <td data-label="Role" class="nowrap">
                            <span class="badge outline">{{ stateLabel(user.role) }}</span>
                        </td>
                        <td data-label="Plan" class="nowrap"><PlanBadge :plan="user.plan" /></td>
                        <td data-label="Sign-in">{{ user.providers.map(stateLabel).join(", ") || "—" }}</td>
                        <td data-label="Children" class="num">{{ formatNumber(user.children) }}</td>
                        <td data-label="Devices" class="num">{{ formatNumber(user.devices) }}</td>
                        <td data-label="Support" class="nowrap">
                            <span v-if="user.supportAccess" class="badge sky"><LifeBuoy :size="12" aria-hidden="true" />Granted</span>
                            <span v-else class="muted">—</span>
                        </td>
                        <td data-label="Created" class="nowrap"><DateLabel :value="user.createdAt" date-only /></td>
                        <td data-label="Last login" class="nowrap"><DateLabel :value="user.lastLoginAt" relative empty="Never" /></td>
                    </tr>
                    <tr v-if="data && !data.items.length" class="empty">
                        <td colspan="9">{{ filtered ? "No users match these filters." : "No users yet." }}</td>
                    </tr>
                    <tr v-if="!data && loading" class="empty">
                        <td colspan="9" role="status">Loading users…</td>
                    </tr>
                </tbody>
            </table>
        </div>
    </section>
    <AppPagination v-if="data" :page="data.page" :page-size="data.pageSize" :total="data.total" :disabled="loading" @change="update({page: $event})" />
</template>

<style scoped>
/* Own line below the name. */
.review {
    display: flex;
    width: fit-content;
    margin-top: 4px;
}
</style>
