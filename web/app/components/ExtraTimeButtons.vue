<script setup lang="ts">
// Grant or remove extra screen time for today.
import {Minus, Plus} from "lucide-vue-next"
import type {ChildSummary} from "~~/shared/types/api"

const props = defineProps<{child: ChildSummary}>()
const emit = defineEmits<{changed: []}>()
const config = useRuntimeConfig()
const children = useChildrenStore()
const {t} = useI18n()
const {confirm, confirmExtraTime} = useConfirm()
const {busy, error, success, run} = useApiAction()
const presets = config.public.extraTimePresets as number[]

async function grant(minutes: number) {
    if (!(await confirmExtraTime(props.child))) {
        return
    }
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}/extra-time`, {method: "POST", body: {minutes}}), t("dashboard.extraTime.added", {count: minutes}))
    if (updated) {
        children.upsert(updated)
        emit("changed")
    }
}

async function revoke() {
    const {id, name} = props.child
    const confirmed = await confirm({title: t("dashboard.extraTime.remove"), message: t("dashboard.extraTime.confirmRemove", {name}), danger: true})
    if (!confirmed || props.child.id !== id) {
        return
    }
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${id}/extra-time`, {method: "DELETE"}), t("dashboard.extraTime.removed"))
    if (updated) {
        children.upsert(updated)
        emit("changed")
    }
}
</script>

<template>
    <div class="stack" style="gap: 8px">
        <div class="chips">
            <button v-for="minutes in presets" :key="minutes" class="chip" type="button" :disabled="busy" @click="grant(minutes)"><Plus :size="13" /> {{ t("common.time.minutesShort", {count: minutes}) }}</button>
            <button v-if="child.today.extraMinutes > 0" class="chip button-danger" type="button" :disabled="busy" @click="revoke"><Minus :size="13" aria-hidden="true" /> {{ t("dashboard.extraTime.remove") }}</button>
        </div>
        <p v-if="success" class="alert alert-success">{{ success }}</p>
        <p v-if="error" class="alert alert-error">{{ error }}</p>
    </div>
</template>
