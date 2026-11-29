<script setup lang="ts">
// Always-present live region, so screen readers announce notices that appear after an action.
import {CircleAlert, CircleCheck, TriangleAlert} from "lucide-vue-next"
import type {Notice} from "../composables/useAction"

defineProps<{notice: Notice | null}>()
const icons = {success: CircleCheck, error: CircleAlert, warning: TriangleAlert}
</script>

<template>
    <div aria-live="polite" aria-atomic="true">
        <p v-if="notice" class="notice" :class="notice.tone" :role="notice.tone === 'error' ? 'alert' : 'status'">
            <component :is="icons[notice.tone]" :size="18" aria-hidden="true" /><span>{{ notice.text }}</span>
        </p>
    </div>
</template>
