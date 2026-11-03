<script setup lang="ts">
// Register a new device for a child and show its pairing QR.
import type {DeviceSummary} from "~~/shared/types/api"

const props = defineProps<{childId: string; childName: string}>()
const emit = defineEmits<{close: []; created: [device: DeviceSummary]}>()
const {t, dateTime} = useI18n()
const {busy, error, run} = useApiAction()
const form = ref({name: "", platform: "android" as "android" | "ios"})
const created = ref<DeviceSummary | null>(null)

async function submit() {
    const device = await run(() => $fetch<DeviceSummary>(`/api/children/${props.childId}/devices`, {method: "POST", body: form.value}))
    if (device) {
        created.value = device
        emit("created", device)
    }
}
</script>

<template>
    <OverlayDialog :title="t(created ? 'dashboard.devices.pairTitle' : 'dashboard.devices.addTitle')" @close="emit('close')">
        <form v-if="!created" class="stack" @submit.prevent="submit">
            <label class="field">{{ t("dashboard.devices.name") }} <input v-model="form.name" class="input" type="text" required maxlength="60" :placeholder="t('dashboard.devices.namePlaceholder', {name: childName})" /></label>
            <label class="field">
                {{ t("dashboard.devices.platform") }}
                <select v-model="form.platform" class="select">
                    <option value="android">{{ t("dashboard.devices.android") }}</option>
                    <option value="ios">{{ t("dashboard.devices.ios") }}</option>
                    <option value="macos" disabled>{{ t("dashboard.devices.macos") }}</option>
                    <option value="windows" disabled>{{ t("dashboard.devices.windows") }}</option>
                </select>
            </label>
            <p v-if="error" class="alert alert-error">{{ error }}</p>
            <div class="form-actions">
                <button class="button button-primary" type="submit" :disabled="busy">{{ t("dashboard.devices.createCode") }}</button>
                <button class="button" type="button" @click="emit('close')">{{ t("dashboard.actions.cancel") }}</button>
            </div>
        </form>
        <div v-else class="qr-box">
            <img :src="created.pairing!.qr" :alt="t('dashboard.devices.qrAlt')" />
            <span class="pair-code">{{ created.pairing!.code }}</span>
            <p class="muted" style="font-size: 0.9rem">
                {{ t("dashboard.devices.installOn") }} <strong>{{ created.name }}</strong
                >{{ t("dashboard.devices.installSteps", {time: dateTime(created.pairing!.expiresAt)}) }}
            </p>
            <button class="button button-primary" type="button" @click="emit('close')">{{ t("dashboard.actions.done") }}</button>
        </div>
    </OverlayDialog>
</template>
