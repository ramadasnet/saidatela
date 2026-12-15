<script setup lang="ts">
// Child detail page with tabs for screen time, apps, schedules, holiday mode, devices, timeline and settings.
import {ArrowLeftRight, EyeOff, Plus, Sparkles, Trash2} from "lucide-vue-next"
import {planIds} from "~~/shared/plans"
import type {ChildSummary, UsageDaySummary} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})

const route = useRoute()
const children = useChildrenStore()
const childId = computed(() => String(route.params.id))
const child = computed(() => children.byId(childId.value))
const {data: family} = await useFamily()

const {t, locale} = useI18n()
const {confirm} = useConfirm()
const {confirmLeave, saving, saveAll} = useUnsavedChanges()
useSeoMeta({title: () => child.value?.name ?? t("dashboard.child.fallbackTitle")})

const tabs = ["time", "apps", "schedules", "holiday", "devices", "timeline", "settings"] as const
type TabId = (typeof tabs)[number]
// A child without devices opens on the devices tab so the first device can be added right away.
const initialTab = (): TabId => tabs.find((entry) => entry === route.query.tab) ?? (child.value && !child.value.devices.length ? "devices" : "time")
const tab = ref<TabId>(initialTab())
const switchingChild = ref(false)
const otherChildren = computed(() => children.list.filter((entry) => entry.id !== childId.value))
watch(tab, (value) => navigateTo({query: {...route.query, tab: value}}, {replace: true}))

async function switchTab(next: TabId) {
    if (next === tab.value || !(await confirmLeave())) {
        return
    }
    tab.value = next
}

function selectTab(event: Event) {
    const select = event.target as HTMLSelectElement
    const next = tabs.find((entry) => entry === select.value)
    select.value = tab.value
    if (next) void switchTab(next)
}

async function switchChild(id: string) {
    switchingChild.value = false
    await navigateTo({path: `/dashboard/children/${id}`, query: {tab: tab.value}})
}
// The page is reused across children, and the children may load after hydration: pick the tab again then.
watch(
    () => child.value?.id,
    () => {
        tab.value = initialTab()
    }
)

// Lazy data for the usage chart; the timeline loads its own events.
const {data: usage, refresh: refreshUsage} = await useFetch<UsageDaySummary[]>(() => `/api/children/${childId.value}/usage?days=14`, {default: () => [], server: false, lazy: true})
const timelineDevice = ref("")
const timeline = ref<{refresh: () => Promise<void>} | null>(null)
const appsEditor = ref<{refreshUsage: () => Promise<void>} | null>(null)
watch(childId, () => (timelineDevice.value = ""))

const addingDevice = ref(false)
const deviceLimitReached = computed(() => !!family.value && !!child.value && child.value.devices.length >= family.value.limits.devicesPerChild)
// Next plan up from the current one, none on the highest plan.
const upgradePlan = computed(() => family.value && planIds[planIds.indexOf(family.value.plan) + 1])
const {busy: savingPrivacy, error: privacyError, run: runPrivacy} = useApiAction()
const {busy: savingSettings, error: settingsError, run: runSettings} = useApiAction()
const {busy: deleting, error: deleteError, run: runDelete} = useApiAction()
// Saving and deleting the child exclude each other, so a PATCH never races the DELETE.
const settingsBusy = computed(() => saving.value || savingPrivacy.value || savingSettings.value)
const settingsValidationError = ref("")
// Local profile buffer: only follows the store copy while untouched, so the 60s poll cannot reset it mid-typing.
const {
    form: settings,
    dirty: settingsDirty,
    saved: settingsSaved,
    reset: resetSettings
} = useFormSync(() => ({
    name: child.value?.name ?? "",
    birthMonth: child.value?.birthMonth !== undefined ? String(child.value.birthMonth) : "",
    birthYear: child.value?.birthYear !== undefined ? String(child.value.birthYear) : "",
    color: child.value?.color ?? ""
}))
const {form: privacy, dirty: privacyDirty, saved: privacySaved, reset: resetPrivacy} = useFormSync(() => ({privacyMode: child.value?.config.privacyMode ?? false}))
watch(childId, () => resetPrivacy())

async function savePrivacy(): Promise<boolean> {
    if (deleting.value) {
        return false
    }
    const targetChildId = childId.value
    const sent = {...privacy.value}
    const updated = await runPrivacy(() => $fetch<ChildSummary>(`/api/children/${targetChildId}`, {method: "PATCH", body: {config: sent}}))
    if (updated) {
        if (children.byId(targetChildId)) {
            children.upsert(updated)
        }
        privacySaved(sent)
        void timeline.value?.refresh()
        return true
    }
    return false
}
// The page component is reused across /dashboard/children/:id. A dirty profile must not follow the route.
watch(childId, () => {
    settingsValidationError.value = ""
    resetSettings()
})
watch(
    () => [settings.value.name, settings.value.birthMonth, settings.value.birthYear] as const,
    ([name, month, year]) => {
        if (settingsValidationError.value && name.trim() && Boolean(month) === Boolean(year)) {
            settingsValidationError.value = ""
        }
    }
)

async function reload() {
    await Promise.all([refreshChild(childId.value), refreshUsage(), timeline.value?.refresh(), appsEditor.value?.refreshUsage()])
}

async function refreshChild(id: string) {
    const fresh = await $fetch<ChildSummary>(`/api/children/${id}`)
    if (childId.value === id) children.upsert(fresh)
}

onMounted(() => {
    watch(
        [tab, childId],
        ([selected, id]) => {
            if (selected === "apps") void refreshChild(id).catch(() => {})
        },
        {immediate: true}
    )
})

async function saveSettings(): Promise<boolean> {
    if (deleting.value) {
        return false
    }
    const targetChildId = childId.value
    settingsValidationError.value = ""
    if (!settings.value.name.trim()) {
        settingsValidationError.value = t("dashboard.validation.nameRequired")
        return false
    }
    const hasMonth = Boolean(settings.value.birthMonth)
    const hasYear = Boolean(settings.value.birthYear)
    if (hasMonth !== hasYear) {
        settingsValidationError.value = t("dashboard.validation.birthdayIncomplete")
        return false
    }
    // Snapshot before the request: anything typed while the save is in flight stays dirty afterwards.
    const sent = JSON.parse(JSON.stringify(settings.value))
    const hadBirthday = child.value?.birthMonth !== undefined || child.value?.birthYear !== undefined
    const birthday = hasMonth && hasYear ? {birthMonth: Number(settings.value.birthMonth), birthYear: Number(settings.value.birthYear)} : null
    // Only send the birthday when it changed: a stored birthday can fall out of the rolling validation window over time.
    const birthdayChanged = birthday ? birthday.birthMonth !== child.value?.birthMonth || birthday.birthYear !== child.value?.birthYear : hadBirthday
    const payload = {
        name: settings.value.name,
        ...(birthdayChanged ? (birthday ?? {birthMonth: null, birthYear: null}) : {}),
        color: settings.value.color
    }
    const updated = await runSettings(() => $fetch<ChildSummary>(`/api/children/${targetChildId}`, {method: "PATCH", body: payload}))
    if (updated) {
        if (children.byId(targetChildId)) {
            children.upsert(updated)
        }
        settingsSaved(sent)
        return true
    }
    return false
}

const privacyFormEl = ref<HTMLFormElement | null>(null)
const settingsFormEl = ref<HTMLFormElement | null>(null)
const settingsFormError = computed(() => settingsValidationError.value || settingsError.value)
registerUnsavedForm(privacyDirty, savePrivacy, resetPrivacy, privacyFormEl, privacyError, childId)
registerUnsavedForm(
    settingsDirty,
    saveSettings,
    () => {
        settingsValidationError.value = ""
        resetSettings()
    },
    settingsFormEl,
    settingsFormError,
    childId
)

// Enter in the profile form runs the shared save of the save bar, so it joins the same save lock.
function submitSettings() {
    if (!deleting.value) {
        void saveAll()
    }
}

async function removeChild() {
    const name = child.value?.name ?? ""
    const request = {title: t("dashboard.child.deleteChild"), message: t("dashboard.child.deleteConfirm", {name}), danger: true, typeToConfirm: {text: name, label: t("dashboard.child.deleteTypeName", {name})}}
    if (!child.value || settingsBusy.value || !(await confirm(request)) || settingsBusy.value || deleting.value) {
        return
    }
    const result = await runDelete(() => api(`/api/children/${childId.value}`, {method: "DELETE"}))
    if (result) {
        resetPrivacy()
        resetSettings()
        children.remove(childId.value)
        await navigateTo("/dashboard")
    }
}

// Keep usage and device status current while the page is open.
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
    timer = setInterval(reload, 60_000)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
    <div v-if="child">
        <div class="page-heading row child-heading">
            <ChildAvatar class="avatar-large" :name="child.name" :color="child.color" />
            <div class="child-heading-details">
                <h2 class="child-name-row">
                    {{ child.name }}
                    <span v-if="child.config.privacyMode" class="privacy-icon" :title="t('dashboard.privacy.enabled')" :aria-label="t('dashboard.privacy.enabled')"><EyeOff :size="18" /></span>
                </h2>
                <span class="muted" style="font-size: 0.88rem"
                    >{{ t("dashboard.deviceCount", {count: child.devices.length}) }}<template v-if="family"> · {{ family.timezone }}</template></span
                >
            </div>
            <button v-if="otherChildren.length" type="button" class="button child-switch" :aria-label="t('dashboard.child.switchChild')" aria-haspopup="dialog" @click="switchingChild = true">
                <ArrowLeftRight :size="20" aria-hidden="true" />
            </button>
        </div>

        <OverlayDialog v-if="switchingChild" :title="t('dashboard.child.switchChild')" @close="switchingChild = false">
            <div class="stack">
                <button v-for="entry in otherChildren" :key="entry.id" type="button" class="button child-switch-option" @click="switchChild(entry.id)"><ChildAvatar :name="entry.name" :color="entry.color" /> {{ entry.name }}</button>
            </div>
        </OverlayDialog>

        <select class="select child-section" :aria-label="t('dashboard.child.section')" @change="selectTab">
            <option v-for="entry in tabs" :key="entry" :value="entry" :selected="tab === entry">{{ t(`dashboard.child.tabs.${entry}`) }}</option>
        </select>
        <div class="tabs" role="tablist">
            <button v-for="entry in tabs" :key="entry" type="button" role="tab" :aria-selected="tab === entry" :class="{active: tab === entry}" @click="switchTab(entry)">{{ t(`dashboard.child.tabs.${entry}`) }}</button>
        </div>

        <div v-if="tab === 'time'" class="stack" style="gap: 20px">
            <TimeRequests :child-id="childId" @changed="reload" />
            <div class="grid grid-2">
                <div class="card">
                    <div class="card-header">
                        <h3>{{ t("dashboard.child.today") }}</h3>
                        <span class="muted num" style="font-size: 0.85rem">{{ new Date(`${child.today.date}T12:00:00`).toLocaleDateString(locale, {weekday: "long", day: "numeric", month: "long"}) }}</span>
                    </div>
                    <TimeBudget :today="child.today" />
                    <p class="eyebrow plain" style="margin: 22px 0 10px">{{ t("dashboard.child.giveExtra") }}</p>
                    <ExtraTimeButtons :child="child" @changed="reload" />
                </div>
                <div class="card">
                    <div class="card-header">
                        <h3>{{ t("dashboard.child.lastDays") }}</h3>
                    </div>
                    <UsageChart :days="usage ?? []" />
                </div>
            </div>
            <WeekLimitsEditor :key="child.id" :child="child" />
            <BonusesEditor :key="`bonuses-${child.id}`" :child="child" />
        </div>

        <AppPoliciesEditor v-else-if="tab === 'apps'" :key="child.id" ref="appsEditor" :child="child" />
        <div v-else-if="tab === 'schedules' && family" class="stack">
            <SchedulesEditor :key="child.id" :child="child" :limits="family.limits" />
            <LocationSchedulesEditor :key="`location-${child.id}`" :child="child" :max="family.limits.locationSchedules" />
        </div>
        <HolidayEditor v-else-if="tab === 'holiday'" :key="child.id" :child="child" />

        <div v-else-if="tab === 'devices'" class="stack" style="gap: 20px">
            <div class="row spread">
                <p class="muted" style="margin: 0">{{ family ? t("dashboard.child.devicesOfPlan", {count: child.devices.length, max: family.limits.devicesPerChild, plan: family.limits.name}) : "" }}</p>
                <div class="row device-add">
                    <NuxtLink v-if="deviceLimitReached && upgradePlan" class="upgrade-hint" :to="`/pricing?highlight=${upgradePlan}`"><Sparkles :size="14" /> {{ t("dashboard.child.upgradeForMore") }}</NuxtLink>
                    <button class="button button-primary" type="button" :disabled="!family || deviceLimitReached" @click="addingDevice = true"><Plus :size="17" /> {{ t("dashboard.child.addDevice") }}</button>
                </div>
            </div>
            <div v-if="!child.devices.length" class="empty">{{ t("dashboard.child.noDevices") }}</div>
            <div v-else class="grid grid-2">
                <DeviceCard v-for="device in child.devices" :key="device.id" :device="device" :next-dns="child.config.nextDns" @changed="reload" />
            </div>
            <AddDeviceDialog v-if="addingDevice" :child-id="child.id" :child-name="child.name" @close="addingDevice = false" @created="reload" />
        </div>

        <div v-else-if="tab === 'timeline'" class="card">
            <div class="card-header">
                <h3>{{ t("dashboard.child.timeline") }}</h3>
                <select v-model="timelineDevice" class="select compact" :aria-label="t('dashboard.fields.device')">
                    <option value="">{{ t("dashboard.fields.allDevices") }}</option>
                    <option v-for="device in child.devices" :key="device.id" :value="device.id">{{ device.name }}</option>
                </select>
            </div>
            <TimelineList ref="timeline" :child-id="childId" :device-id="timelineDevice" :privacy-mode="child.config.privacyMode" />
        </div>

        <div v-else-if="tab === 'settings'" class="grid grid-2">
            <form ref="privacyFormEl" class="card" @submit.prevent="savePrivacy">
                <div class="card-header">
                    <h3>{{ t("dashboard.privacy.title") }}</h3>
                    <button class="switch" :class="{on: privacy.privacyMode}" type="button" role="switch" :aria-checked="privacy.privacyMode" :aria-label="t('dashboard.privacy.title')" @click="privacy.privacyMode = !privacy.privacyMode" />
                </div>
                <p class="card-note">{{ t("dashboard.privacy.note") }}</p>
                <p v-if="family && !family.limits.autoLocation" class="card-note">{{ t("dashboard.privacy.autoLocationPlan") }}</p>
            </form>
            <form ref="settingsFormEl" class="card" @submit.prevent="submitSettings">
                <div class="card-header">
                    <h3>{{ t("dashboard.child.profile") }}</h3>
                </div>
                <div class="stack">
                    <label class="field">{{ t("dashboard.fields.name") }} <input v-model="settings.name" class="input" type="text" required maxlength="60" /></label>
                    <BirthdaySelect v-model:birth-month="settings.birthMonth" v-model:birth-year="settings.birthYear" :timezone="family?.timezone" />
                    <div class="field">
                        {{ t("dashboard.fields.color") }}
                        <div class="swatches" role="radiogroup" :aria-label="t('dashboard.fields.color')">
                            <button
                                v-for="color in childColors"
                                :key="color"
                                type="button"
                                class="swatch"
                                :class="{active: settings.color === color}"
                                :style="{background: color}"
                                role="radio"
                                :aria-checked="settings.color === color"
                                :aria-label="color"
                                @click="settings.color = color"
                            />
                            <label
                                class="swatch swatch-custom"
                                :class="{active: !childColors.includes(settings.color)}"
                                :style="{background: childColors.includes(settings.color) ? undefined : settings.color}"
                                :title="t('dashboard.fields.customColor')"
                            >
                                <input v-model="settings.color" class="sr-only" type="color" :aria-label="t('dashboard.fields.customColor')" />
                            </label>
                        </div>
                    </div>
                </div>
                <div v-if="settingsFormError" class="form-actions">
                    <span class="alert alert-error">{{ settingsFormError }}</span>
                </div>
            </form>
            <div class="card">
                <div class="card-header">
                    <h3>{{ t("dashboard.child.dangerZone") }}</h3>
                </div>
                <p class="card-note">{{ t("dashboard.child.deleteNote", {name: child.name}) }}</p>
                <div class="form-actions">
                    <button class="button button-danger" type="button" :disabled="deleting || settingsBusy" @click="removeChild"><Trash2 :size="16" /> {{ t("dashboard.child.deleteChild") }}</button>
                    <span v-if="deleteError" class="alert alert-error">{{ deleteError }}</span>
                </div>
            </div>
        </div>
    </div>
    <div v-else class="empty">{{ t("dashboard.child.notFound") }}</div>
</template>

<style scoped>
.child-heading {
    gap: 16px;
    flex-wrap: nowrap;
}
.child-heading-details {
    min-width: 0;
    overflow-wrap: anywhere;
}
.child-section,
.child-switch {
    display: none;
}
.child-switch-option {
    justify-content: flex-start;
}
@media (max-width: 920px) {
    .tabs {
        display: none;
    }
    .child-section {
        display: block;
        margin-bottom: 24px;
    }
    .child-switch {
        display: inline-flex;
        margin-inline-start: auto;
        padding: 0;
        width: 44px;
        min-height: 44px;
        flex: none;
    }
}
</style>

<style scoped>
.device-add {
    gap: 14px;
}
.upgrade-hint {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.86rem;
    font-weight: 560;
    color: var(--accent-deep);
    text-decoration: underline;
    text-decoration-color: transparent;
    text-underline-offset: 3px;
    transition: text-decoration-color 0.15s;
}
.upgrade-hint:hover {
    text-decoration-color: currentColor;
}
</style>
