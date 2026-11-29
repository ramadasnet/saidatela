<script setup lang="ts">
// Admin audit log: every admin change and family data view, filterable by admin and action, with expandable details.
import {ChevronDown, RefreshCw, Search, X} from "lucide-vue-next"
import type {AuditList} from "../../shared/contracts"

useHead({title: "Audit · Saidatela Admin"})
const {$api} = useNuxtApp()
const {filters, apiQuery, update} = useListQuery(["actor", "action"] as const)
const {data, status, error, refresh} = await useFetch<AuditList>("/api/audit", {query: apiQuery, $fetch: $api})
const loading = computed(() => status.value === "pending")

const form = reactive({actor: filters.value.actor, action: filters.value.action})
watch(filters, (value) => Object.assign(form, {actor: value.actor, action: value.action}))
const filtered = computed(() => Object.values(filters.value).some(Boolean))
const open = ref(new Set<string>())

function toggle(id: string) {
    const next = new Set(open.value)
    if (!next.delete(id)) next.add(id)
    open.value = next
}
const json = (value: unknown) => JSON.stringify(value, null, 2)
</script>

<template>
    <div class="page-heading">
        <div>
            <p class="eyebrow">Accountability</p>
            <h1>Audit log</h1>
            <p class="muted small" aria-live="polite">{{ data ? `${formatNumber(data.total)} ${filtered ? "matching" : ""} entries` : "Loading…" }}</p>
        </div>
        <button type="button" class="icon-button" title="Refresh audit log" aria-label="Refresh audit log" :disabled="loading" @click="refresh()">
            <RefreshCw :size="18" :class="{spin: loading}" aria-hidden="true" />
        </button>
    </div>

    <form class="audit-filters" role="search" @submit.prevent="update({actor: form.actor.trim(), action: form.action.trim()})">
        <label class="field">
            <span>Admin</span>
            <input v-model="form.actor" class="input" type="search" placeholder="admin@example.com" autocomplete="off" />
        </label>
        <label class="field">
            <span>Action</span>
            <input v-model="form.action" class="input" type="search" placeholder="e.g. user.delete" autocomplete="off" />
        </label>
        <div class="actions">
            <button type="submit" class="button primary"><Search :size="16" aria-hidden="true" />Filter</button>
            <button v-if="filtered" type="button" class="button" @click="update({actor: '', action: ''})"><X :size="16" aria-hidden="true" />Clear</button>
        </div>
    </form>

    <p v-if="error" class="notice error" role="alert">{{ errorLabel(error) }}</p>

    <section class="card table-card" :class="{loading}" aria-label="Audit entries">
        <div class="table-scroll">
            <table class="table responsive">
                <thead>
                    <tr>
                        <th scope="col">Time</th>
                        <th scope="col">Admin</th>
                        <th scope="col">Action</th>
                        <th scope="col">Target</th>
                        <th scope="col">Result</th>
                        <th scope="col"><span class="sr-only">Details</span></th>
                    </tr>
                </thead>
                <tbody>
                    <template v-for="entry in data?.items" :key="entry.id">
                        <tr>
                            <td data-label="Time">
                                <DateLabel :value="entry.createdAt" /><span v-if="entry.finishedAt && entry.finishedAt !== entry.createdAt" class="secondary">finished <DateLabel :value="entry.finishedAt" relative /></span>
                            </td>
                            <td data-label="Admin">
                                <button type="button" class="link-button" title="Show only this admin" @click="update({actor: entry.actor, action: filters.action})">{{ entry.actor }}</button>
                            </td>
                            <td data-label="Action">
                                <button type="button" class="link-button mono" title="Show only this action" @click="update({actor: filters.actor, action: entry.action})">{{ entry.action }}</button>
                            </td>
                            <td data-label="Target" class="mono wide">{{ entry.target || "—" }}</td>
                            <td data-label="Result" class="nowrap"><StatusBadge :status="entry.status" /></td>
                            <td>
                                <button v-if="entry.details !== undefined && entry.details !== null" type="button" class="button small" :aria-expanded="open.has(entry.id)" :aria-controls="`details-${entry.id}`" @click="toggle(entry.id)">
                                    Details<ChevronDown :size="14" aria-hidden="true" :class="{flipped: open.has(entry.id)}" />
                                </button>
                            </td>
                        </tr>
                        <tr v-if="open.has(entry.id)" :id="`details-${entry.id}`" class="details-row">
                            <td colspan="6" class="wide">
                                <pre>{{ json(entry.details) }}</pre>
                            </td>
                        </tr>
                    </template>
                    <tr v-if="data && !data.items.length" class="empty">
                        <td colspan="6">{{ filtered ? "No entries match these filters." : "No admin activity recorded yet." }}</td>
                    </tr>
                    <tr v-if="!data && loading" class="empty">
                        <td colspan="6" role="status">Loading audit log…</td>
                    </tr>
                </tbody>
            </table>
        </div>
    </section>
    <AppPagination v-if="data" :page="data.page" :page-size="data.pageSize" :total="data.total" :disabled="loading" @change="update({page: $event})" />
</template>

<style scoped>
.audit-filters {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    margin-bottom: 16px;
}
@media (min-width: 720px) {
    .audit-filters {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
        align-items: end;
    }
}
.link-button {
    padding: 4px 0;
    min-height: 32px;
    border: 0;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
    overflow-wrap: anywhere;
}
.link-button:hover {
    color: var(--accent-deep);
    text-decoration: underline;
}
.flipped {
    transform: rotate(180deg);
}
.details-row td {
    background: var(--paper);
}
</style>
