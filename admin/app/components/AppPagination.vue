<script setup lang="ts">
// Previous / next pager with the visible range, for any Page<T> answer.
import {ChevronLeft, ChevronRight} from "lucide-vue-next"

const props = defineProps<{page: number; pageSize: number; total: number; disabled?: boolean}>()
const emit = defineEmits<{change: [page: number]}>()
const pages = computed(() => Math.max(1, Math.ceil(props.total / Math.max(1, props.pageSize))))
const first = computed(() => (props.total ? (props.page - 1) * props.pageSize + 1 : 0))
const last = computed(() => Math.min(props.total, props.page * props.pageSize))
</script>

<template>
    <nav v-if="total > 0" class="pagination" aria-label="Pagination">
        <span class="num">{{ formatNumber(first) }}–{{ formatNumber(last) }} of {{ formatNumber(total) }}</span>
        <div class="actions">
            <button type="button" class="button small" :disabled="disabled || page <= 1" @click="emit('change', page - 1)"><ChevronLeft :size="16" aria-hidden="true" />Previous</button>
            <span class="num" aria-current="page">Page {{ page }} of {{ pages }}</span>
            <button type="button" class="button small" :disabled="disabled || page >= pages" @click="emit('change', page + 1)">Next<ChevronRight :size="16" aria-hidden="true" /></button>
        </div>
    </nav>
</template>
