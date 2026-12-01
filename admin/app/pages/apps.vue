<script setup lang="ts">
// Child apps per platform: device health, version adoption, and the editable download link (a setting in Infisical).
import {BellRing, Check, ExternalLink, Pencil, RefreshCw, TriangleAlert} from "lucide-vue-next"
import type {AppsResponse, PlatformView, SettingsResponse, SettingsUpdate} from "../../shared/contracts"

useHead({title: "Apps · Saidatela Admin"})
const {$api} = useNuxtApp()
const {data, status, error, refresh} = await useFetch<AppsResponse>("/api/apps", {$fetch: $api})
const loading = computed(() => status.value === "pending")
const {busy, notice, run} = useAction()

const editing = ref("")
const draft = ref("")

/** Counts devices that do not run the latest app version. */
function outdated(view: PlatformView) {
    return view.appVersions.filter((entry) => !entry.latest).reduce((sum, entry) => sum + entry.devices, 0)
}
const widest = (counts: number[]) => Math.max(1, ...counts)

function edit(view: PlatformView) {
    editing.value = view.platform
    draft.value = view.downloadUrl
}

/** Saves the download link with the current settings revision: a URL, "" to clear it, or null for the default. */
async function saveLink(view: PlatformView, value: string | null) {
    const saved = await run(
        "link",
        async () => {
            const settings = await $api<SettingsResponse>("/api/settings")
            const body: SettingsUpdate = {revision: settings.revision, changes: {[view.downloadKey]: value}}
            await $api<SettingsResponse>("/api/settings", {method: "PATCH", body})
            return true
        },
        `${platformNames[view.platform]} download link ${value === null ? "reverted to the default" : value === "" ? "cleared" : "saved"}. It applies after the web and admin apps restart.`
    )
    if (!saved) return
    editing.value = ""
    await refresh()
}
</script>

<template>
    <div class="page-heading">
        <div>
            <p class="eyebrow">Child apps</p>
            <h1>Apps</h1>
            <p class="muted small">
                <template v-if="data">Measured <DateLabel :value="data.measuredAt" relative /> · offline after {{ data.offlineAfterMinutes }} minutes without contact</template>
                <template v-else-if="loading">Loading…</template>
            </p>
        </div>
        <button type="button" class="icon-button" title="Refresh apps" aria-label="Refresh apps" :disabled="loading" @click="refresh()"><RefreshCw :size="18" :class="{spin: loading}" aria-hidden="true" /></button>
    </div>

    <p v-if="error" class="notice error" role="alert">{{ errorLabel(error) }}</p>
    <p v-if="loading && !data" class="state" role="status">Loading apps…</p>
    <NoticeBar :notice="notice" />

    <template v-if="data">
        <p class="notice" :class="data.push.configured ? 'success' : 'warning'">
            <component :is="data.push.configured ? BellRing : TriangleAlert" :size="18" aria-hidden="true" />
            <span v-if="data.push.configured"
                >Push notifications (Firebase) are configured<template v-if="data.push.projectId">
                    for project <span class="mono">{{ data.push.projectId }}</span></template
                >.</span
            >
            <span v-else>Push notifications (Firebase) are not configured. Devices cannot be woken up remotely.</span>
        </p>

        <div class="grid two" :class="{loading}">
            <section v-for="view in data.platforms" :key="view.platform" class="card platform" :aria-labelledby="`platform-${view.platform}`">
                <div class="card-heading">
                    <h2 :id="`platform-${view.platform}`" class="platform-title"><component :is="platformIcons[view.platform]" :size="20" aria-hidden="true" />{{ platformNames[view.platform] ?? view.platform }}</h2>
                    <span class="muted small">Last paired <DateLabel :value="view.lastPairedAt" relative empty="never" /></span>
                </div>

                <dl class="counts">
                    <div>
                        <dt>Devices</dt>
                        <dd>{{ formatNumber(view.devices.total) }}</dd>
                    </div>
                    <div>
                        <dt>Active</dt>
                        <dd>{{ formatNumber(view.devices.active) }}</dd>
                    </div>
                    <div>
                        <dt>Pending</dt>
                        <dd>{{ formatNumber(view.devices.pending) }}</dd>
                    </div>
                    <div>
                        <dt>Online</dt>
                        <dd>{{ formatNumber(view.devices.online) }}</dd>
                    </div>
                    <div>
                        <dt>Unprotected</dt>
                        <dd :class="{warn: view.devices.unprotected > 0}">{{ formatNumber(view.devices.unprotected) }}</dd>
                    </div>
                    <div>
                        <dt>Push ready</dt>
                        <dd>{{ formatNumber(view.devices.pushReady) }}</dd>
                    </div>
                </dl>

                <h3>App versions</h3>
                <p v-if="outdated(view)" class="notice warning compact">
                    <TriangleAlert :size="16" aria-hidden="true" /><span>{{ formatNumber(outdated(view)) }} device{{ outdated(view) === 1 ? "" : "s" }} on outdated versions</span>
                </p>
                <ul v-if="view.appVersions.length" class="bars">
                    <li v-for="entry in view.appVersions" :key="entry.version" class="bar-row">
                        <span
                            ><span class="mono">{{ entry.version }}</span
                            ><span v-if="entry.latest" class="badge good">Latest</span><span v-else class="sr-only">(outdated)</span></span
                        >
                        <span class="bar-track" aria-hidden="true"><span class="bar-fill" :class="{warn: !entry.latest}" :style="{width: `${(entry.devices / widest(view.appVersions.map((item) => item.devices))) * 100}%`}"></span></span>
                        <strong class="num">{{ formatNumber(entry.devices) }}</strong>
                    </li>
                </ul>
                <p v-else class="muted small">No devices reported a version yet.</p>

                <div class="grid two lists">
                    <div>
                        <h3>OS versions</h3>
                        <ul v-if="view.osVersions.length" class="list-plain">
                            <li v-for="entry in view.osVersions" :key="entry.version">
                                <span class="mono">{{ entry.version }}</span><strong class="num count">{{ formatNumber(entry.devices) }}</strong>
                            </li>
                        </ul>
                        <p v-else class="muted small">None reported.</p>
                    </div>
                    <div>
                        <h3>Top models</h3>
                        <ul v-if="view.models.length" class="list-plain">
                            <li v-for="entry in view.models" :key="entry.model">
                                <span>{{ entry.model }}</span><strong class="num count">{{ formatNumber(entry.devices) }}</strong>
                            </li>
                        </ul>
                        <p v-else class="muted small">None reported.</p>
                    </div>
                </div>

                <div class="download">
                    <h3>Download link</h3>
                    <form v-if="editing === view.platform" class="link-form" @submit.prevent="saveLink(view, draft.trim())">
                        <label class="field" :for="`link-${view.platform}`">
                            <span class="sr-only">{{ platformNames[view.platform] }} download URL</span>
                            <input :id="`link-${view.platform}`" v-model="draft" class="input" type="url" placeholder="https://" autocomplete="off" :aria-describedby="`link-hint-${view.platform}`" />
                            <small :id="`link-hint-${view.platform}`"
                                >Setting <span class="mono">{{ view.downloadKey }}</span>. Leave empty to hide the download.</small
                            >
                        </label>
                        <div class="actions">
                            <button type="submit" class="button primary small" :disabled="!!busy"><Check :size="16" aria-hidden="true" />{{ busy === "link" ? "Saving…" : "Save" }}</button>
                            <button type="button" class="button small" :disabled="!!busy" @click="saveLink(view, null)">Revert to default</button>
                            <button type="button" class="button small" :disabled="!!busy" @click="editing = ''">Cancel</button>
                        </div>
                    </form>
                    <div v-else class="link-view">
                        <a v-if="view.downloadUrl" :href="view.downloadUrl" target="_blank" rel="noopener noreferrer" class="text-link">{{ view.downloadUrl }}<ExternalLink :size="14" aria-hidden="true" /></a>
                        <span v-else class="muted small">No download link set.</span>
                        <button type="button" class="button small" :disabled="!!busy || !!editing" @click="edit(view)"><Pencil :size="14" aria-hidden="true" />Edit</button>
                    </div>
                </div>
            </section>
        </div>
    </template>
</template>

<style scoped>
.platform-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin: 0;
}
.platform h3 {
    margin-top: 18px;
}
.counts {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1px;
    margin: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius-small);
    background: var(--line);
}
.counts > div {
    padding: 10px 12px;
    background: var(--surface);
}
.counts dt {
    color: var(--ink-2);
    font-size: 0.76rem;
}
.counts dd {
    margin: 0;
    font-size: 1.2rem;
    font-weight: 650;
}
.counts dd.warn {
    color: var(--sun-ink);
}
.compact {
    padding: 8px 12px;
    margin-bottom: 12px;
    font-size: 0.84rem;
}
.bar-row .badge {
    margin-left: 4px;
}
.lists {
    gap: 0 16px;
}
.lists .list-plain li {
    flex-wrap: nowrap;
    padding: 6px 0;
    font-size: 0.86rem;
}
.count {
    margin-left: auto;
}
.download {
    margin-top: 4px;
    padding-top: 2px;
}
.link-view {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}
.link-view .text-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    font-size: 0.86rem;
}
.link-form {
    display: grid;
    gap: 10px;
}
</style>
