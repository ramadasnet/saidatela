<script setup lang="ts">
// App policies (always allow / block), system app blocks and NextDNS.
import {Search} from "lucide-vue-next"
import type {AppPolicyOption, ChildSummary} from "~~/shared/types/api"
import type {AppPolicyEntry} from "~~/shared/types/domain"

const props = defineProps<{child: ChildSummary}>()
const children = useChildrenStore()
const {busy, error, success, run} = useApiAction()

const search = ref("")
const iosOnly = computed(() => props.child.devices.length > 0 && props.child.devices.every((device) => device.platform === "ios"))

// Editable copy of the policy map, system blocks and NextDNS settings; follows the child only while untouched.
function toForm() {
    return {
        policies: Object.fromEntries(props.child.config.apps.map((entry) => [entry.appId, entry.policy])) as Record<string, AppPolicyOption>,
        system: {...props.child.config.system},
        nextDns: {enabled: props.child.config.nextDns?.enabled ?? false, code: props.child.config.nextDns?.code ?? ""}
    }
}
const {form, saved} = useFormSync(toForm)

// Apps with no explicit entry use the "Default" policy; the map alone cannot express that.
function policyOf(appId: string): AppPolicyOption {
    return form.value.policies[appId] ?? "default"
}

function setPolicy(appId: string, event: Event) {
    form.value.policies[appId] = (event.target as HTMLSelectElement).value as AppPolicyOption
}

// Apps known from the devices plus any app that has a policy but is no longer installed.
const apps = computed(() => {
    const known = new Map(props.child.apps.map((app) => [app.appId, app]))
    for (const entry of props.child.config.apps) {
        if (!known.has(entry.appId)) {
            known.set(entry.appId, {appId: entry.appId, name: entry.appId, platforms: []})
        }
    }
    const term = search.value.trim().toLowerCase()
    return [...known.values()].filter((app) => !term || app.name.toLowerCase().includes(term) || app.appId.toLowerCase().includes(term)).sort((a, b) => a.name.localeCompare(b.name))
})

async function save() {
    const entries: AppPolicyEntry[] = Object.entries(form.value.policies)
        .filter(([, policy]) => policy !== "default")
        .map(([appId, policy]) => ({appId, policy: policy as AppPolicyEntry["policy"]}))
    const sent = JSON.parse(JSON.stringify(form.value))
    const updated = await run(
        () => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {apps: entries, system: form.value.system, nextDns: form.value.nextDns.enabled || form.value.nextDns.code ? form.value.nextDns : null}}}),
        "App rules saved."
    )
    if (updated) {
        children.upsert(updated)
        saved(sent)
    }
}
</script>

<template>
    <form class="stack" style="gap: 20px" @submit.prevent="save">
        <div class="card">
            <div class="card-header">
                <h3>System apps and DNS</h3>
            </div>
            <div class="stack">
                <label class="checkbox"><input v-model="form.system.settingsBlocked" type="checkbox" /> Block the system Settings app <small class="muted">(Android only)</small></label>
                <label class="checkbox"><input v-model="form.system.storeBlocked" type="checkbox" /> Block Play Store / App Store</label>
                <div class="row" style="margin-top: 8px">
                    <label class="checkbox"><input v-model="form.nextDns.enabled" type="checkbox" /> Use NextDNS</label>
                    <input v-model="form.nextDns.code" class="input compact" type="text" placeholder="NextDNS ID" :required="form.nextDns.enabled" maxlength="12" />
                    <small class="muted"
                        >The device will use the encrypted endpoint <span class="mono">https://dns.nextdns.io/{{ form.nextDns.code || "id" }}</span></small
                    >
                </div>
            </div>
        </div>

        <div class="card">
            <div class="card-header">
                <h3>App policies</h3>
                <label class="row" style="gap: 6px"><Search :size="16" /> <input v-model="search" class="input compact" type="search" placeholder="Search apps" /></label>
            </div>
            <p class="muted" style="font-size: 0.9rem">
                By default an app can be used while {{ child.name }} still has screen time and is within the allowed hours. <strong>Always allow</strong> ignores the daily limit (allowed hours still apply). <strong>Always block</strong> closes the
                app immediately if it is opened.
            </p>
            <p v-if="iosOnly" class="alert alert-info">iOS does not expose app identities. Choose which apps to block or always allow on the device itself, in the Saidatela parent area.</p>
            <div v-if="!apps.length" class="empty">No apps reported yet. Apps appear here after a device has been paired and synced.</div>
            <table v-else class="table">
                <thead>
                    <tr>
                        <th>App</th>
                        <th>Platforms</th>
                        <th style="width: 200px">Policy</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="app in apps" :key="app.appId">
                        <td>
                            <strong>{{ app.name }}</strong>
                            <br />
                            <span class="muted mono" style="font-size: 0.75rem">{{ app.appId }}</span>
                        </td>
                        <td>
                            <span v-for="platform in app.platforms" :key="platform" class="badge badge-gray" style="margin-right: 4px">{{ platform === "ios" ? "iOS" : "Android" }}</span>
                        </td>
                        <td>
                            <select class="select" :value="policyOf(app.appId)" @change="setPolicy(app.appId, $event)">
                                <option value="default">Default</option>
                                <option value="allow_always">Always allow</option>
                                <option value="block">Always block</option>
                            </select>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <div class="form-actions">
            <button class="button button-primary" type="submit" :disabled="busy">Save app rules</button>
            <span v-if="success" class="alert alert-success">{{ success }}</span>
            <span v-if="error" class="alert alert-error">{{ error }}</span>
        </div>
    </form>
</template>
