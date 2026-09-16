<script setup lang="ts">
// Register a new device for a child and show its pairing QR.
import type {DeviceSummary} from "~~/shared/types/api"

const props = defineProps<{childId: string}>()
const emit = defineEmits<{close: []; created: [device: DeviceSummary]}>()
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
    <OverlayDialog :title="created ? 'Pair the device' : 'Add a device'" @close="emit('close')">
        <form v-if="!created" class="stack" @submit.prevent="submit">
            <label class="field">Device name <input v-model="form.name" class="input" type="text" required maxlength="60" placeholder="Lucas' phone" /></label>
            <label class="field">
                Platform
                <select v-model="form.platform" class="select">
                    <option value="android">Android phone or tablet</option>
                    <option value="ios">iPhone or iPad</option>
                </select>
            </label>
            <p v-if="error" class="alert alert-error">{{ error }}</p>
            <div class="form-actions">
                <button class="button button-primary" type="submit" :disabled="busy">Create pairing code</button>
                <button class="button" type="button" @click="emit('close')">Cancel</button>
            </div>
        </form>
        <div v-else class="qr-box">
            <img :src="created.pairing!.qr" alt="Pairing QR code" />
            <span class="pair-code">{{ created.pairing!.code }}</span>
            <p class="muted" style="font-size: 0.9rem">
                Install the Chapperone app on <strong>{{ created.name }}</strong
                >, open it and scan this QR code or type the code. It expires at {{ formatDateTime(created.pairing!.expiresAt) }}; you can generate a new one from the device card.
            </p>
            <button class="button button-primary" type="button" @click="emit('close')">Done</button>
        </div>
    </OverlayDialog>
</template>
