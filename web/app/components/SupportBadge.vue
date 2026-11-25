<script setup lang="ts">
// Yes / partial / no badge of the feature and comparison tables.
import {Check, Minus, TriangleAlert} from "lucide-vue-next"
import type {Support} from "~~/shared/competitors"

defineProps<{support: Support}>()
const {t} = useI18n()
</script>

<template>
    <span v-if="support === 'yes'" class="badge badge-teal"><Check :size="13" /> {{ t("site.features.yes") }}</span>
    <span v-else-if="support === 'partial'" class="badge badge-sun"><TriangleAlert :size="13" /> {{ t("site.features.partial") }}</span>
    <span v-else class="badge"><Minus :size="13" /> {{ t("site.features.no") }}</span>
</template>
