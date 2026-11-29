<script setup lang="ts">
// Plan pill: Free is neutral, Plus is blue, Max is dark.
import type {PlanId} from "../../shared/contracts"

defineProps<{plan: PlanId}>()
const tones: Record<PlanId, string> = {free: "outline", plus: "info", max: "ink"}
</script>

<template>
    <span class="badge" :class="tones[plan]">{{ planNames[plan] ?? plan }}</span>
</template>
