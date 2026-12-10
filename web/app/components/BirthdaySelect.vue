<script setup lang="ts">
// Month and year selectors for a child's birthday, with live dynamic age display.
import {ageFromBirth} from "~~/shared/screen-time"

// The family timezone: bounds and age use the family's local date, like the server validation.
const props = defineProps<{timezone?: string}>()
const birthMonth = defineModel<string>("birthMonth", {required: true})
const birthYear = defineModel<string>("birthYear", {required: true})

const {t, locale} = useI18n()

const today = familyToday(props.timezone)
const currentYear = Number(today.slice(0, 4))
const currentMonth = Number(today.slice(5, 7))

// The last 26 years, plus a stored birth year that has since aged out of that range so it stays selected.
const years = computed(() => {
    const recent = Array.from({length: 26}, (_, index) => currentYear - index)
    const stored = Number(birthYear.value)
    return birthYear.value && !recent.includes(stored) ? [...recent, stored] : recent
})
const months = computed(() =>
    Array.from({length: 12}, (_, index) => {
        const value = index + 1
        const raw = new Date(2000, index, 1).toLocaleDateString(locale.value, {month: "long"})
        return {value, label: raw.charAt(0).toUpperCase() + raw.slice(1)}
    })
)

watch(birthYear, (year) => {
    if (Number(year) === currentYear && Number(birthMonth.value) > currentMonth) {
        birthMonth.value = ""
    }
})

const calculatedAge = computed(() => {
    if (!birthYear.value || !birthMonth.value) {
        return undefined
    }
    return ageFromBirth(Number(birthYear.value), Number(birthMonth.value), today)
})
</script>

<template>
    <div class="field">
        {{ t("dashboard.fields.birthdayOptional") }}
        <div class="birthday-inputs">
            <select v-model="birthMonth" class="select compact" :aria-label="t('dashboard.fields.birthMonth')">
                <option value="">{{ t("dashboard.fields.birthMonth") }}</option>
                <option v-for="month in months" :key="month.value" :value="String(month.value)" :disabled="Number(birthYear) === currentYear && month.value > currentMonth">{{ month.label }}</option>
            </select>
            <select v-model="birthYear" class="select compact" :aria-label="t('dashboard.fields.birthYear')">
                <option value="">{{ t("dashboard.fields.birthYear") }}</option>
                <option v-for="year in years" :key="year" :value="String(year)">{{ year }}</option>
            </select>
            <span v-if="calculatedAge !== undefined" class="muted birthday-age">{{ t("dashboard.fields.ageYears", {count: calculatedAge}) }}</span>
        </div>
    </div>
</template>

<style scoped>
.birthday-inputs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}
.birthday-age {
    font-size: 0.85rem;
}
</style>
