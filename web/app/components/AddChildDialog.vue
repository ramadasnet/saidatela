<script setup lang="ts">
// Modal dialog to register a new child with optional birthday and color.
import {ageFromBirth, defaultDailyLimitForAge} from "~~/shared/screen-time"
import type {ChildSummary} from "~~/shared/types/api"

const props = defineProps<{timezone?: string}>()
const emit = defineEmits<{close: []; created: [child: ChildSummary]}>()

const {t, limit} = useI18n()
const children = useChildrenStore()
const defaults = useRuntimeConfig().public.screenTimeDefaults as {dailyLimitMinutes: number; window: {start: string; end: string}}
const colors = childColors
const form = ref({
    name: "",
    birthMonth: "",
    birthYear: "",
    color: colors[children.list.length % colors.length]!
})
const validationError = ref("")
const {busy, error, run} = useApiAction()
// Escape, the backdrop or the close button can dismiss the dialog while the request is in flight: do not navigate then.
let dismissed = false
onBeforeUnmount(() => {
    dismissed = true
})

const selectedAge = computed(() => {
    if (!form.value.birthYear || !form.value.birthMonth) {
        return undefined
    }
    return ageFromBirth(Number(form.value.birthYear), Number(form.value.birthMonth), familyToday(props.timezone))
})

const previewLimit = computed(() => defaultDailyLimitForAge(selectedAge.value, defaults.dailyLimitMinutes))

watch(
    () => [form.value.birthMonth, form.value.birthYear] as const,
    ([month, year]) => {
        if (validationError.value && Boolean(month) === Boolean(year)) {
            validationError.value = ""
        }
    }
)

async function submit() {
    validationError.value = ""
    const hasMonth = Boolean(form.value.birthMonth)
    const hasYear = Boolean(form.value.birthYear)
    if (hasMonth !== hasYear) {
        validationError.value = t("dashboard.validation.birthdayIncomplete")
        return
    }
    const body = {
        name: form.value.name,
        ...(hasMonth && hasYear ? {birthMonth: Number(form.value.birthMonth), birthYear: Number(form.value.birthYear)} : {}),
        color: form.value.color
    }
    const child = await run(() => $fetch<ChildSummary>("/api/children", {method: "POST", body}))
    if (child) {
        children.upsert(child)
        emit("created", child)
        if (dismissed) {
            return
        }
        emit("close")
        await navigateTo(`/dashboard/children/${child.id}`)
    }
}
</script>

<template>
    <OverlayDialog :title="t('dashboard.overview.addChildTitle')" @close="emit('close')">
        <form class="stack" style="gap: 18px" @submit.prevent="submit">
            <label class="field">{{ t("dashboard.fields.name") }} <input v-model="form.name" class="input" type="text" required maxlength="60" :placeholder="t('dashboard.overview.namePlaceholder')" /></label>
            <BirthdaySelect v-model:birth-month="form.birthMonth" v-model:birth-year="form.birthYear" :timezone="timezone" />
            <div class="field">
                {{ t("dashboard.fields.color") }}
                <div class="swatches" role="radiogroup" :aria-label="t('dashboard.fields.color')">
                    <button
                        v-for="color in colors"
                        :key="color"
                        type="button"
                        class="swatch"
                        :class="{active: form.color === color}"
                        :style="{background: color}"
                        role="radio"
                        :aria-checked="form.color === color"
                        :aria-label="color"
                        @click="form.color = color"
                    />
                </div>
            </div>
            <p class="muted" style="font-size: 0.88rem; margin: 0">
                {{ t("dashboard.overview.defaults", {limit: limit(previewLimit), start: defaults.window.start, end: defaults.window.end}) }}
            </p>
            <p v-if="validationError || error" class="alert alert-error">{{ validationError || error }}</p>
            <div class="form-actions" style="margin-top: 4px">
                <button class="button button-primary" type="submit" :disabled="busy">{{ t("dashboard.actions.create") }}</button>
                <button class="button" type="button" :disabled="busy" @click="emit('close')">{{ t("dashboard.actions.cancel") }}</button>
            </div>
        </form>
    </OverlayDialog>
</template>
