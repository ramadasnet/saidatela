<script setup lang="ts">
import {MapPin, Plus, Trash2} from "lucide-vue-next"
import type {ChildSummary} from "~~/shared/types/api"
import {locationScheduleRadius, weekdays, type LocationSchedule, type Weekday} from "~~/shared/types/domain"

type Draft = Omit<LocationSchedule, "latitude" | "longitude"> & {latitude: number | null; longitude: number | null}

const props = defineProps<{child: ChildSummary; max: boolean}>()
const children = useChildrenStore()
const {t} = useI18n()
const {busy, error, success, run} = useApiAction()
const {form: schedules, dirty, saved, reset} = useFormSync<Draft[]>(() => props.child.config.locationSchedules)
const openMap = ref<number | null>(null)

const valid = computed(() =>
    schedules.value.every(
        (rule) =>
            rule.name.trim() &&
            rule.days.length &&
            !windowError(rule.start, rule.end) &&
            rule.latitude !== null &&
            rule.longitude !== null &&
            Number.isInteger(rule.radiusMeters) &&
            rule.radiusMeters >= locationScheduleRadius.min &&
            rule.radiusMeters <= locationScheduleRadius.max
    )
)

function add() {
    openMap.value = schedules.value.length
    schedules.value.push({id: "", name: "", days: ["mon"], start: "15:00", end: "16:00", latitude: null, longitude: null, radiusMeters: 150})
}

function toggleDay(rule: Draft, day: Weekday) {
    rule.days = rule.days.includes(day) ? rule.days.filter((item) => item !== day) : [...rule.days, day]
}

function remove(index: number) {
    schedules.value.splice(index, 1)
    if (openMap.value === index) openMap.value = null
    else if (openMap.value !== null && openMap.value > index) openMap.value--
}

function setCenter(rule: Draft, [longitude, latitude]: [number, number]) {
    rule.longitude = longitude
    rule.latitude = latitude
}

async function save(): Promise<boolean> {
    if (!props.max || !valid.value || schedules.value.length > 50) return false
    const sent = JSON.parse(JSON.stringify(schedules.value)) as Draft[]
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {locationSchedules: sent.map((rule) => ({...rule, id: rule.id || undefined}))}}}), t("dashboard.schedules.saved"))
    if (updated) {
        children.upsert(updated)
        if (JSON.stringify(sent) === JSON.stringify(schedules.value)) {
            schedules.value = structuredClone(updated.config.locationSchedules)
            saved()
        } else saved(sent)
        return true
    }
    return false
}

const formEl = ref<HTMLFormElement | null>(null)
registerUnsavedForm(dirty, save, reset, formEl)
</script>

<template>
    <form ref="formEl" class="card" @submit.prevent="save">
        <div class="card-header">
            <h3>{{ t("dashboard.locationSchedules.title") }}</h3>
            <button v-if="max" class="button button-small" type="button" :disabled="schedules.length >= 50" @click="add"><Plus :size="15" /> {{ t("dashboard.locationSchedules.add") }}</button>
        </div>
        <p class="muted">{{ t("dashboard.locationSchedules.help") }}</p>
        <p v-if="!max" class="alert alert-warn">
            {{ t("dashboard.locationSchedules.requiresMax") }}
            <NuxtLink to="/pricing?highlight=max">{{ t("dashboard.schedules.upgradeToCreate") }}</NuxtLink>
        </p>
        <template v-else>
            <p v-if="child.config.privacyMode" class="alert alert-warn">{{ t("dashboard.locationSchedules.privacy") }}</p>
            <div v-if="!schedules.length" class="empty">{{ t("dashboard.locationSchedules.empty") }}</div>
            <div class="stack">
                <div v-for="(rule, index) in schedules" :key="rule.id || index" class="schedule-card">
                    <div class="form-row">
                        <label class="field">{{ t("dashboard.fields.name") }} <input v-model="rule.name" class="input" type="text" required maxlength="60" /></label>
                        <label class="field">{{ t("dashboard.schedules.from") }} <input v-model="rule.start" class="input" type="time" required /></label>
                        <label class="field">{{ t("dashboard.schedules.until") }} <input v-model="rule.end" class="input" type="time" required /></label>
                        <label class="field">
                            {{ t("dashboard.locationSchedules.radius") }}
                            <input v-model.number="rule.radiusMeters" class="input" type="number" required :min="locationScheduleRadius.min" :max="locationScheduleRadius.max" />
                        </label>
                        <button class="icon-button" type="button" :aria-label="t('dashboard.schedules.remove')" @click="remove(index)"><Trash2 :size="16" /></button>
                    </div>
                    <div class="chips">
                        <button v-for="day in weekdays" :key="day" class="chip" :class="{active: rule.days.includes(day)}" type="button" :aria-pressed="rule.days.includes(day)" @click="toggleDay(rule, day)">
                            {{ t(`common.weekdaysShort.${day}`) }}
                        </button>
                    </div>
                    <div class="row">
                        <button class="button button-small" type="button" :aria-expanded="openMap === index" @click="openMap = openMap === index ? null : index"><MapPin :size="15" /> {{ t("dashboard.locationSchedules.choose") }}</button>
                        <small class="muted">{{ rule.latitude === null ? t("dashboard.locationSchedules.noLocation") : `${rule.latitude.toFixed(5)}, ${rule.longitude?.toFixed(5)}` }}</small>
                    </div>
                    <LazyLocationScheduleMap
                        v-if="openMap === index"
                        :center="rule.latitude === null || rule.longitude === null ? null : [rule.longitude, rule.latitude]"
                        :radius="rule.radiusMeters"
                        @center="setCenter(rule, $event)"
                        @radius="rule.radiusMeters = $event"
                    />
                </div>
            </div>
            <div class="form-actions">
                <button class="button button-primary" type="submit" :disabled="busy || !dirty || !valid">{{ t("dashboard.schedules.save") }}</button>
                <span v-if="!valid && dirty" class="muted">{{ t("dashboard.locationSchedules.incomplete") }}</span>
                <span v-if="success" class="alert alert-success">{{ success }}</span>
                <span v-if="error" class="alert alert-error">{{ error }}</span>
            </div>
        </template>
    </form>
</template>
