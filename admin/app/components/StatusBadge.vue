<script setup lang="ts">
// State pill for subscription, device and audit states; the label always carries the meaning, color only reinforces it.
const props = defineProps<{status?: string | null; empty?: string}>()
const tones: Record<string, string> = {
    active: "good",
    paying: "good",
    succeeded: "good",
    trialing: "info",
    promo: "info",
    pending: "warn",
    incomplete: "warn",
    incomplete_expired: "outline",
    scheduled_cancel: "warn",
    past_due: "bad",
    unpaid: "bad",
    failed: "bad",
    canceled: "outline",
    cancelled: "outline",
    expired: "outline",
    ended: "outline",
    paused: "warn"
}
const tone = computed(() => (props.status ? (tones[props.status] ?? "") : "outline"))
</script>

<template>
    <span class="badge" :class="tone">{{ status ? stateLabel(status) : (empty ?? "None") }}</span>
</template>
