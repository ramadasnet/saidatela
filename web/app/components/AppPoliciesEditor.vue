<script setup lang="ts">
// App policies (always allow / block), system app blocks and NextDNS.
import {Search} from "lucide-vue-next"
import {shouldWarnAboutPrivateDnsAfterDisable} from "~~/shared/next-dns"
import {formatDuration} from "~~/shared/time"
import type {AppPolicyOption, ChildSummary} from "~~/shared/types/api"
import type {AppPolicyEntry} from "~~/shared/types/domain"
import {appsWithPolicy} from "~/utils/app-policies"

const props = defineProps<{child: ChildSummary}>()
const children = useChildrenStore()
const {t} = useI18n()
const {error, run} = useApiAction()
const {data: usage, refresh: refreshUsage} = useFetch<{appId: string; usedSeconds: number}[]>(() => `/api/children/${props.child.id}/app-usage`, {server: false, lazy: true})
const appSeconds = computed(() => new Map(usage.value?.map((entry) => [entry.appId, entry.usedSeconds])))
defineExpose({refreshUsage})

function formatAppUsage(seconds: number): string {
    return seconds < 60 ? `${seconds}s` : formatDuration(seconds)
}

const search = ref("")
const showPrivateDnsDisableAlert = ref(false)
const iosOnly = computed(() => props.child.devices.length > 0 && props.child.devices.every((device) => device.platform === "ios"))

// Settings apps of Android, Windows and macOS (as listed by the child apps): the "Block settings" switch above controls them.
const settingsAppIds = new Set(["com.android.settings", "com.samsung.android.settings", "systemsettings.exe", "control.exe", "mmc.exe", "regedit.exe", "systempropertiesadvanced.exe", "com.apple.systempreferences", "com.apple.Settings"])

// Editable copy of the policy map, system blocks and NextDNS settings; follows the child only while untouched.
// Settings apps blocked by an older policy entry turn on the switch, and those entries are dropped on save; allow_always entries are kept.
function toForm() {
    const settingsPolicies = props.child.config.apps.filter((entry) => settingsAppIds.has(entry.appId))
    return {
        policies: Object.fromEntries(props.child.config.apps.filter((entry) => !settingsAppIds.has(entry.appId)).map((entry) => [entry.appId, entry.policy])) as Record<string, AppPolicyOption>,
        system: {...props.child.config.system, settingsBlocked: props.child.config.system.settingsBlocked || settingsPolicies.some((entry) => entry.policy === "block")},
        nextDns: {enabled: props.child.config.nextDns?.enabled ?? false, code: props.child.config.nextDns?.code ?? ""}
    }
}
const {form, dirty, saved, reset} = useFormSync(toForm)

// Apps with no explicit entry use the "Default" policy; the map alone cannot express that.
function policyOf(appId: string): AppPolicyOption {
    return form.value.policies[appId] ?? "default"
}

function setPolicy(appId: string, event: Event) {
    form.value.policies[appId] = (event.target as HTMLSelectElement).value as AppPolicyOption
}

// Apps known from the devices plus any app that has a policy but is no longer installed, except Settings.
const apps = computed(() => {
    return appsWithPolicy(props.child.apps, props.child.config.apps).filter((app) => !settingsAppIds.has(app.appId))
})
const filteredApps = computed(() => {
    const matches = wildcardMatcher(search.value)
    return apps.value.filter((app) => matches(app.name) || matches(app.appId))
})

// Inline validation: NextDNS needs its configuration ID while enabled.
const formError = computed(() => (form.value.nextDns.enabled && !form.value.nextDns.code.trim() ? t("dashboard.validation.nextDnsCodeMissing") : ""))

async function save(): Promise<boolean> {
    if (formError.value) {
        return false
    }
    const entries: AppPolicyEntry[] = Object.entries(form.value.policies)
        .filter(([, policy]) => policy !== "default")
        .map(([appId, policy]) => ({appId, policy: policy as AppPolicyEntry["policy"]}))
    entries.push(...props.child.config.apps.filter((entry) => settingsAppIds.has(entry.appId) && entry.policy === "allow_always"))
    const sent = JSON.parse(JSON.stringify(form.value))
    const wasNextDnsEnabled = props.child.config.nextDns?.enabled === true
    const updated = await run(() =>
        $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {apps: entries, system: form.value.system, nextDns: form.value.nextDns.enabled || form.value.nextDns.code ? form.value.nextDns : null}}})
    )
    if (updated) {
        if (updated.config.nextDns?.enabled) {
            showPrivateDnsDisableAlert.value = false
        } else if (shouldWarnAboutPrivateDnsAfterDisable(wasNextDnsEnabled, updated.config.nextDns, updated.devices)) {
            showPrivateDnsDisableAlert.value = true
        }
        children.upsert(updated)
        saved(sent)
        return true
    }
    return false
}

const formEl = ref<HTMLFormElement | null>(null)
registerUnsavedForm(
    dirty,
    save,
    reset,
    formEl,
    computed(() => formError.value || error.value)
)
</script>

<template>
    <form ref="formEl" class="stack" style="gap: 20px" @submit.prevent="save">
        <div class="card">
            <div class="card-header">
                <h3>{{ t("dashboard.apps.systemTitle") }}</h3>
            </div>
            <div class="stack">
                <div class="row settings-block">
                    <label class="checkbox"><input v-model="form.system.settingsBlocked" type="checkbox" aria-describedby="system-settings-platforms" /> {{ t("dashboard.apps.blockSettings") }}</label>
                    <small id="system-settings-platforms" class="muted">{{ t("dashboard.apps.androidOnly") }}</small>
                </div>
                <label class="checkbox"><input v-model="form.system.storeBlocked" type="checkbox" /> {{ t("dashboard.apps.blockStore") }}</label>
                <div class="row" style="margin-top: 8px">
                    <label class="checkbox"
                        ><input v-model="form.nextDns.enabled" type="checkbox" /> <span><LinkedText :text="t('dashboard.apps.useNextDns')" /></span
                    ></label>
                    <input v-model="form.nextDns.code" class="input compact" type="text" :placeholder="t('dashboard.apps.nextDnsId')" :required="form.nextDns.enabled" maxlength="12" />
                    <small class="muted"
                        >{{ t("dashboard.apps.nextDnsEndpoint") }} <span class="mono">https://dns.nextdns.io/{{ form.nextDns.code || "id" }}</span></small
                    >
                </div>
                <p v-if="showPrivateDnsDisableAlert" class="alert alert-warn" role="status">{{ t("dashboard.apps.nextDnsDisabledPrivateDns") }}</p>
            </div>
        </div>

        <div class="card">
            <div class="card-header">
                <h3>{{ t("dashboard.apps.policiesTitle") }}</h3>
                <label v-if="apps.length" class="app-search">
                    <Search :size="16" aria-hidden="true" />
                    <input v-model="search" class="input compact" type="search" :placeholder="t('dashboard.apps.searchHint')" :aria-label="t('dashboard.apps.search')" />
                </label>
            </div>
            <p class="muted" style="font-size: 0.9rem">
                {{ t("dashboard.apps.defaultHelp", {name: child.name}) }} <strong>{{ t("dashboard.apps.alwaysAllow") }}</strong> {{ t("dashboard.apps.alwaysAllowHelp") }} <strong>{{ t("dashboard.apps.alwaysBlock") }}</strong>
                {{ t("dashboard.apps.alwaysBlockHelp") }}
            </p>
            <p v-if="iosOnly" class="alert alert-info">{{ t("dashboard.apps.iosOnly") }}</p>
            <div v-if="!apps.length" class="empty">{{ t("dashboard.apps.empty") }}</div>
            <div v-else-if="!filteredApps.length" class="empty">{{ t("dashboard.apps.noMatches", {term: search.trim()}) }}</div>
            <table v-else class="table apps-table">
                <thead>
                    <tr>
                        <th>{{ t("dashboard.apps.app") }}</th>
                        <th>{{ t("dashboard.apps.platforms") }}</th>
                        <th class="policy-cell">{{ t("dashboard.apps.policy") }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="app in filteredApps" :key="app.appId" :class="policyOf(app.appId) === 'allow_always' ? 'policy-row-allow' : policyOf(app.appId) === 'block' ? 'policy-row-block' : ''">
                        <td class="app-cell">
                            <strong>{{ app.name }}</strong>
                            <span class="muted mono app-id">{{ app.appId }}</span>
                            <small v-if="!child.config.privacyMode && appSeconds.has(app.appId)" class="muted">{{ t("dashboard.apps.usedToday", {used: formatAppUsage(appSeconds.get(app.appId)!)}) }}</small>
                        </td>
                        <td class="platforms-cell">
                            <div class="platforms">
                                <span v-for="platform in app.platforms" :key="platform" class="badge badge-gray">{{ t(`dashboard.devices.${platform}`) }}</span>
                            </div>
                        </td>
                        <td class="policy-cell">
                            <select
                                class="select"
                                :aria-label="t('dashboard.apps.policyFor', {app: app.name})"
                                :class="policyOf(app.appId) === 'allow_always' ? 'policy-select-allow' : policyOf(app.appId) === 'block' ? 'policy-select-block' : ''"
                                :value="policyOf(app.appId)"
                                @change="setPolicy(app.appId, $event)"
                            >
                                <option value="default">{{ t("dashboard.apps.default") }}</option>
                                <option value="allow_always">{{ t("dashboard.apps.alwaysAllow") }}</option>
                                <option value="block">{{ t("dashboard.apps.alwaysBlock") }}</option>
                            </select>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <div v-if="formError" class="form-actions">
            <span class="alert alert-error">{{ formError }}</span>
        </div>
    </form>
</template>

<style scoped>
@media (max-width: 600px) {
    .settings-block {
        gap: 4px;
    }
    .settings-block .checkbox {
        width: 100%;
    }
    .settings-block small {
        margin-inline-start: 30px;
    }
}
</style>

<style scoped>
.app-search {
    position: relative;
    display: flex;
    align-items: center;
}
.app-search svg {
    position: absolute;
    left: 10px;
    color: var(--ink-2);
    pointer-events: none;
}
.app-search .input {
    width: 240px;
    padding-left: 32px;
}
.apps-table td:first-child {
    padding-left: 12px;
}
.app-cell {
    min-width: 0;
}
.app-cell strong,
.app-id {
    display: block;
    overflow-wrap: anywhere;
}
.app-id {
    font-size: 0.75rem;
}
.platforms {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
}
.policy-cell {
    width: 200px;
}
.policy-cell .select {
    min-width: 160px;
}
.policy-row-allow {
    background: color-mix(in srgb, var(--moss-soft) 55%, transparent);
}
.policy-row-allow td:first-child {
    box-shadow: inset 3px 0 0 var(--moss);
}
.policy-row-block {
    background: color-mix(in srgb, var(--danger-soft) 55%, transparent);
}
.policy-row-block td:first-child {
    box-shadow: inset 3px 0 0 var(--danger);
}
.policy-select-allow {
    background-color: var(--moss-soft);
    border-color: color-mix(in srgb, var(--moss) 45%, transparent);
    color: var(--moss);
    font-weight: 600;
}
.policy-select-block {
    background-color: var(--danger-soft);
    border-color: color-mix(in srgb, var(--danger) 45%, transparent);
    color: var(--danger);
    font-weight: 600;
}
/* Phones: each app becomes a stacked row, with the policy select at full width under its name. */
@media (max-width: 640px) {
    .app-search,
    .app-search .input {
        width: 100%;
    }
    .apps-table thead {
        display: none;
    }
    .apps-table,
    .apps-table tbody {
        display: block;
    }
    .apps-table tr {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 10px 12px;
        padding: 12px;
        border-bottom: 1px solid var(--line);
    }
    .apps-table tr:last-child {
        border-bottom: none;
    }
    .apps-table td,
    .apps-table td:first-child {
        padding: 0;
        border-bottom: none;
    }
    .platforms-cell {
        align-self: start;
    }
    .platforms {
        justify-content: flex-end;
    }
    .policy-cell {
        grid-column: 1 / -1;
        width: auto;
    }
    .policy-cell .select {
        min-width: 0;
    }
    .policy-row-allow td:first-child,
    .policy-row-block td:first-child {
        box-shadow: none;
    }
    .policy-row-allow {
        box-shadow: inset 3px 0 0 var(--moss);
    }
    .policy-row-block {
        box-shadow: inset 3px 0 0 var(--danger);
    }
}
.policy-select-allow option,
.policy-select-block option {
    background: var(--surface);
    color: var(--ink);
    font-weight: 450;
}
</style>
