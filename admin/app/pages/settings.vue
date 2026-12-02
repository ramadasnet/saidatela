<script setup lang="ts">
/**
 * Infisical-backed settings editor. View mode lists every field of a group with its source; edit mode sends only the
 * changed fields with the revision. A change of "" clears a value, null reverts it to the deployment/default value.
 */
import {Info, LockKeyhole, Pencil, RefreshCw, TriangleAlert, Undo2} from "lucide-vue-next"
import type {SettingField, SettingsResponse, SettingsUpdate, SettingsUpdateResponse} from "../../shared/contracts"

useHead({title: "Settings · Saidatela Admin"})
const {$api} = useNuxtApp()
const {data, status, error, refresh} = await useFetch<SettingsResponse>("/api/settings", {$fetch: $api})
const loading = computed(() => status.value === "pending")

const selected = ref("")
const group = computed(() => data.value?.groups.find((item) => item.id === selected.value) ?? data.value?.groups[0])
const editing = ref(false)
const saving = ref(false)
const changes = ref<Record<string, string | null>>({})
const fieldErrors = ref<Record<string, string>>({})
const saveError = ref("")
const stale = ref(false)
const saved = ref("")
const changeCount = computed(() => Object.keys(changes.value).length)

const sources: Record<SettingField["source"], {label: string; tone: string}> = {
    infisical: {label: "Infisical", tone: "info"},
    environment: {label: "Environment", tone: "sky"},
    default: {label: "Default", tone: "outline"}
}
const hints: Partial<Record<SettingField["type"], string>> = {list: "Comma-separated values.", datetime: "ISO-8601, e.g. 2026-12-31T23:59:00Z."}
const inputTypes: Partial<Record<SettingField["type"], string>> = {number: "number", url: "url", email: "email"}

function selectGroup(id: string) {
    selected.value = id
    saved.value = ""
}

function startEdit() {
    changes.value = {}
    fieldErrors.value = {}
    saveError.value = ""
    saved.value = ""
    stale.value = false
    editing.value = true
}

function stopEdit() {
    changes.value = {}
    fieldErrors.value = {}
    saveError.value = ""
    editing.value = false
}

/** Value shown in an edit input: the pending change, else the current value (secrets always start blank). */
function draft(field: SettingField) {
    if (field.key in changes.value) return changes.value[field.key] ?? ""
    return field.secret ? "" : (field.value ?? "")
}

/** Records an edit, dropping it again when it matches the current value (or is blank for a secret). */
function setField(field: SettingField, value: string) {
    delete fieldErrors.value[field.key]
    if (field.secret ? value === "" : value === (field.value ?? "")) delete changes.value[field.key]
    else changes.value[field.key] = value
}

function pending(field: SettingField) {
    if (!(field.key in changes.value)) return ""
    const value = changes.value[field.key]
    if (value === null) return "Will revert to the default value"
    if (value === "") return field.secret ? "Will clear this secret" : "Will be saved empty"
    return field.secret ? "Will be replaced" : "Changed"
}

function display(field: SettingField) {
    if (field.secret) return field.configured ? "•••••••• configured" : "Not configured"
    return field.value || "Not set"
}

async function save() {
    if (!data.value || !changeCount.value || saving.value) return
    saving.value = true
    saveError.value = ""
    fieldErrors.value = {}
    stale.value = false
    const count = changeCount.value
    try {
        const body: SettingsUpdate = {revision: data.value.revision, changes: changes.value}
        const result = await $api<SettingsUpdateResponse>("/api/settings", {method: "PATCH", body})
        data.value = result
        stopEdit()
        const restart = result.restartRequired ? " Restart required: restart the web and admin apps to apply the changes." : ""
        saved.value = `Saved ${count} change${count === 1 ? "" : "s"}.${restart}`
    } catch (failure) {
        const code = errorStatus(failure)
        if (code === 409) stale.value = true
        else {
            fieldErrors.value = errorFields(failure)
            saveError.value = Object.keys(fieldErrors.value).length ? "Some values are invalid. Check the highlighted fields." : errorLabel(failure)
        }
    } finally {
        saving.value = false
    }
}

async function reload() {
    stopEdit()
    stale.value = false
    await refresh()
}
</script>

<template>
    <div class="page-heading">
        <div>
            <p class="eyebrow">Configuration</p>
            <h1>Settings</h1>
            <p v-if="data" class="muted small">
                Environment <span class="mono">{{ data.environment }}</span> · path <span class="mono">{{ data.secretPath }}</span>
            </p>
        </div>
        <button type="button" class="icon-button" title="Reload settings" aria-label="Reload settings" :disabled="editing || loading" @click="refresh()">
            <RefreshCw :size="18" :class="{spin: loading}" aria-hidden="true" />
        </button>
    </div>

    <p v-if="error" class="notice error" role="alert">{{ errorLabel(error) }}</p>
    <p v-if="loading && !data" class="state" role="status">Loading settings…</p>

    <template v-if="data">
        <p class="notice">
            <LockKeyhole :size="18" aria-hidden="true" />
            <span>This editor shows settings stored in Infisical. Saved changes apply only after the web and admin apps restart. Cron schedule changes still need <span class="mono">make cron-deploy</span>.</span>
        </p>
        <p v-if="!data.available" class="notice warning"><TriangleAlert :size="18" aria-hidden="true" /><span>Infisical is not configured for the admin, so settings are read-only. Values below come from the deployment and settings files.</span></p>

        <nav class="chips" aria-label="Settings groups">
            <button v-for="item in data.groups" :key="item.id" type="button" class="chip" :aria-pressed="group?.id === item.id" :disabled="editing" @click="selectGroup(item.id)">
                {{ item.label }}<span v-if="item.fields.some((field) => field.invalid)" class="chip-alert" title="Has invalid values">!</span>
            </button>
        </nav>

        <section v-if="group" class="card" :aria-labelledby="`group-${group.id}`">
            <div class="card-heading">
                <div>
                    <h2 :id="`group-${group.id}`">{{ group.label }}</h2>
                    <p class="muted small">{{ editing ? "Change only what you want to update. Leave secret fields blank to keep their values." : group.description }}</p>
                </div>
                <button v-if="!editing && data.available" type="button" class="button" :disabled="loading" @click="startEdit"><Pencil :size="16" aria-hidden="true" />Edit</button>
            </div>

            <div aria-live="polite">
                <p v-if="saved" class="notice success" role="status">
                    <Info :size="18" aria-hidden="true" /><span>{{ saved }}</span>
                </p>
            </div>

            <dl v-if="!editing" class="fields">
                <div v-for="field in group.fields" :key="field.key" class="field-card" :class="{invalid: field.invalid}">
                    <dt>
                        <span>{{ field.label }}</span><span class="badge" :class="sources[field.source].tone">{{ sources[field.source].label }}</span>
                    </dt>
                    <dd class="value" :class="{muted: field.secret || !field.value, mono: !field.secret && !!field.value}">{{ display(field) }}</dd>
                    <dd v-if="field.hint" class="field-hint">{{ field.hint }}</dd>
                    <dd class="field-hint mono">{{ field.env }}</dd>
                    <dd v-if="field.invalid" class="field-error"><TriangleAlert :size="14" aria-hidden="true" /> Invalid value stored in Infisical: {{ field.invalid }}</dd>
                </div>
            </dl>

            <form v-else novalidate @submit.prevent="save">
                <fieldset class="fields" :disabled="saving">
                    <div v-for="field in group.fields" :key="field.key" class="field-card" :class="{invalid: field.invalid || fieldErrors[field.key]}">
                        <label class="field-label" :for="`setting-${field.key}`">
                            <span>{{ field.label }}</span><span class="badge" :class="sources[field.source].tone">{{ sources[field.source].label }}</span>
                        </label>
                        <select
                            v-if="field.type === 'boolean' || field.type === 'select'"
                            :id="`setting-${field.key}`"
                            class="select"
                            :value="draft(field)"
                            :disabled="changes[field.key] === null"
                            :aria-invalid="!!fieldErrors[field.key]"
                            :aria-describedby="`setting-${field.key}-hint`"
                            @change="setField(field, ($event.target as HTMLSelectElement).value)"
                        >
                            <option v-if="!field.value" value="">Not set</option>
                            <option v-for="option in field.type === 'boolean' ? ['true', 'false'] : (field.options ?? [])" :key="option" :value="option">{{ option }}</option>
                        </select>
                        <textarea
                            v-else-if="field.type === 'text'"
                            :id="`setting-${field.key}`"
                            class="textarea"
                            :value="draft(field)"
                            :placeholder="field.secret && field.configured ? 'Leave blank to keep the current value' : undefined"
                            autocomplete="off"
                            spellcheck="false"
                            :disabled="changes[field.key] === null"
                            :aria-invalid="!!fieldErrors[field.key]"
                            :aria-describedby="`setting-${field.key}-hint`"
                            rows="4"
                            @input="setField(field, ($event.target as HTMLTextAreaElement).value)"
                        ></textarea>
                        <input
                            v-else
                            :id="`setting-${field.key}`"
                            class="input"
                            :type="field.secret ? 'password' : (inputTypes[field.type] ?? 'text')"
                            :value="draft(field)"
                            :placeholder="changes[field.key] === null ? 'Default value' : field.secret ? (field.configured ? 'Leave blank to keep the current value' : 'Not configured') : undefined"
                            :autocomplete="field.secret ? 'new-password' : 'off'"
                            :disabled="changes[field.key] === null"
                            :aria-invalid="!!fieldErrors[field.key]"
                            :aria-describedby="`setting-${field.key}-hint`"
                            spellcheck="false"
                            @input="setField(field, ($event.target as HTMLInputElement).value)"
                        />
                        <span :id="`setting-${field.key}-hint`" class="field-hint">
                            {{ [field.hint, hints[field.type]].filter(Boolean).join(" ") }} <span class="mono">{{ field.env }}</span>
                        </span>
                        <span v-if="fieldErrors[field.key]" class="field-error" role="alert">{{ fieldErrors[field.key] }}</span>
                        <span v-else-if="field.invalid" class="field-error">Invalid value stored in Infisical: {{ field.invalid }}</span>
                        <div class="field-actions">
                            <template v-if="pending(field)">
                                <span class="pending">{{ pending(field) }}</span>
                                <button type="button" class="button small" @click="delete changes[field.key]"><Undo2 :size="14" aria-hidden="true" />Undo</button>
                            </template>
                            <template v-else>
                                <button v-if="field.secret && field.configured" type="button" class="button small" @click="changes[field.key] = ''">Clear value</button>
                                <button v-if="field.source === 'infisical'" type="button" class="button small" @click="changes[field.key] = null">Revert to default</button>
                            </template>
                        </div>
                    </div>
                </fieldset>

                <div aria-live="polite">
                    <p v-if="stale" class="notice warning" role="alert">
                        <TriangleAlert :size="18" aria-hidden="true" />
                        <span>Someone else changed the settings in the meantime. Reload to see the latest values, then apply your changes again.</span>
                    </p>
                    <p v-if="saveError" class="notice error" role="alert">{{ saveError }}</p>
                </div>
                <div class="actions sticky-actions">
                    <button v-if="stale" type="button" class="button primary" @click="reload"><RefreshCw :size="16" aria-hidden="true" />Reload settings</button>
                    <button v-else type="submit" class="button primary" :disabled="saving || !changeCount">
                        {{ saving ? "Saving…" : changeCount ? `Save ${changeCount} change${changeCount === 1 ? "" : "s"}` : "Save changes" }}
                    </button>
                    <button type="button" class="button" :disabled="saving" @click="stopEdit">Cancel</button>
                </div>
            </form>
        </section>
        <p v-else class="state">No settings groups.</p>
    </template>
</template>

<style scoped>
.chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 16px;
}
.chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: var(--touch);
    padding: 8px 14px;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: var(--surface);
    font-size: 0.88rem;
    font-weight: 560;
    cursor: pointer;
}
.chip:hover {
    border-color: var(--ink-3);
}
.chip[aria-pressed="true"] {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--paper);
}
.chip:disabled:not([aria-pressed="true"]) {
    opacity: 0.5;
    cursor: not-allowed;
}
.chip-alert {
    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--danger);
    color: #fff;
    font-size: 0.7rem;
    font-weight: 700;
}
.fields {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
    gap: 12px;
    margin: 0;
}
.field-card {
    display: grid;
    align-content: start;
    gap: 6px;
    min-width: 0;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: var(--radius-small);
    background: var(--paper);
}
.field-card.invalid {
    border-color: var(--danger);
    background: color-mix(in srgb, var(--danger-soft) 40%, var(--paper));
}
.field-card dt,
.field-label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 0.88rem;
    font-weight: 650;
}
.field-card dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
}
.value {
    font-size: 0.9rem;
}
.field-error {
    display: flex;
    align-items: center;
    gap: 4px;
}
.field-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.field-actions:empty {
    display: none;
}
.pending {
    color: var(--accent-deep);
    font-size: 0.8rem;
    font-weight: 600;
}
.sticky-actions {
    position: sticky;
    bottom: 0;
    margin: 16px -16px -16px;
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    border-top: 1px solid var(--line);
    border-radius: 0 0 var(--radius) var(--radius);
    backdrop-filter: blur(8px);
}
@media (min-width: 720px) {
    .sticky-actions {
        margin: 16px -20px -20px;
        padding-inline: 20px;
    }
}
</style>
