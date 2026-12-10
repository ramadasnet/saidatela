<script setup lang="ts">
// Time bonuses: how many self-service bonuses the child gets per week or month, how long each lasts
// and how many can be used on one day.
import type {ChildSummary} from "~~/shared/types/api"
import type {BonusPeriod} from "~~/shared/types/domain"

const props = defineProps<{child: ChildSummary}>()
const children = useChildrenStore()
const {t} = useI18n()
const {busy, error, success, run} = useApiAction()

function toForm() {
    const bonuses = props.child.config.bonuses
    return {
        enabled: bonuses !== null,
        count: bonuses?.count ?? 5,
        period: bonuses?.period ?? ("month" as BonusPeriod),
        minutes: bonuses?.minutes ?? 30,
        maxPerDay: bonuses?.maxPerDay ?? 2
    }
}

const {form, dirty, saved, reset} = useFormSync(toForm)

const formError = computed(() => {
    if (!form.value.enabled) {
        return ""
    }
    const {count, minutes, maxPerDay} = form.value
    if (!Number.isInteger(count) || count < 1 || count > 100 || !Number.isInteger(maxPerDay) || maxPerDay < 1) {
        return t("dashboard.bonuses.invalidCount")
    }
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) {
        return t("dashboard.bonuses.invalidMinutes")
    }
    return maxPerDay > count ? t("dashboard.bonuses.maxPerDayTooHigh") : ""
})

async function save(): Promise<boolean> {
    if (formError.value) {
        return false
    }
    const {enabled, count, period, minutes, maxPerDay} = form.value
    const bonuses = enabled ? {count, period, minutes, maxPerDay} : null
    const sent = {...form.value}
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {bonuses}}}), t("dashboard.bonuses.saved"))
    if (updated) {
        children.upsert(updated)
        saved(sent)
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
            <h3>{{ t("dashboard.bonuses.title") }}</h3>
            <button class="switch" :class="{on: form.enabled}" type="button" role="switch" :aria-checked="form.enabled" :aria-label="t('dashboard.bonuses.enable')" @click="form.enabled = !form.enabled" />
        </div>
        <p class="card-note">{{ t("dashboard.bonuses.note") }}</p>
        <p v-if="child.bonuses" class="alert" :class="child.bonuses.remaining === 0 ? 'alert-warn' : 'alert-info'" style="margin-bottom: 16px">
            {{ t(child.bonuses.period === "week" ? "dashboard.bonuses.usageWeek" : "dashboard.bonuses.usageMonth", {count: child.bonuses.count, used: child.bonuses.usedInPeriod, today: child.bonuses.usedToday}) }}
        </p>
        <template v-if="form.enabled">
            <div class="form-row" style="align-items: center">
                <input v-model.number="form.count" class="input compact" type="number" min="1" max="100" style="width: 72px" :aria-label="t('dashboard.bonuses.count')" />
                {{ t("dashboard.bonuses.bonusesOf") }}
                <input v-model.number="form.minutes" class="input compact" type="number" min="5" max="240" step="5" style="width: 72px" :aria-label="t('dashboard.bonuses.minutes')" />
                {{ t("dashboard.units.minutes") }}
                <select v-model="form.period" class="select" style="width: auto" :aria-label="t('dashboard.bonuses.period')">
                    <option value="week">{{ t("dashboard.bonuses.perWeek") }}</option>
                    <option value="month">{{ t("dashboard.bonuses.perMonth") }}</option>
                </select>
            </div>
            <div class="form-row" style="margin-top: 16px; align-items: center">
                <input v-model.number="form.maxPerDay" class="input compact" type="number" min="1" :max="form.count" style="width: 72px" :aria-label="t('dashboard.bonuses.maxPerDay')" />
                {{ t("dashboard.bonuses.maxPerDay") }}
            </div>
        </template>
        <div class="form-actions">
            <button class="button button-primary" type="submit" :disabled="busy || !dirty || Boolean(formError)">{{ t("dashboard.bonuses.save") }}</button>
            <span v-if="formError" class="alert alert-error">{{ formError }}</span>
            <span v-if="success" class="alert alert-success">{{ success }}</span>
            <span v-if="error" class="alert alert-error">{{ error }}</span>
        </div>
    </form>
</template>
