<script setup lang="ts">
// A one-time code that copies itself to the clipboard when clicked or tapped.
import {Check, Copy} from "lucide-vue-next"

// `text` switches to compact wrapping text for long values such as URLs.
const props = defineProps<{code: string; text?: boolean}>()
const {t} = useI18n()
const copied = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | undefined

// Fallback for browsers without the async clipboard API (for example plain HTTP on a LAN).
function legacyCopy(text: string) {
    const area = document.createElement("textarea")
    area.value = text
    area.setAttribute("readonly", "")
    area.style.position = "fixed"
    area.style.opacity = "0"
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand("copy")
    area.remove()
    return ok
}

async function copy() {
    let ok = false
    try {
        await navigator.clipboard.writeText(props.code)
        ok = true
    } catch {
        ok = legacyCopy(props.code)
    }
    if (!ok) {
        return
    }
    copied.value = true
    clearTimeout(resetTimer)
    resetTimer = setTimeout(() => (copied.value = false), 2000)
}

watch(
    () => props.code,
    () => (copied.value = false)
)
onBeforeUnmount(() => clearTimeout(resetTimer))
</script>

<template>
    <button class="copy-code" :class="[text ? 'copy-code-text' : 'pair-code', {copied}]" type="button" :title="t('dashboard.devices.copyCode')" :aria-label="t('dashboard.devices.copyCodeLabel', {code})" @click="copy">
        <span>{{ code }}</span>
        <Check v-if="copied" :size="18" aria-hidden="true" />
        <Copy v-else :size="18" aria-hidden="true" />
    </button>
    <span class="sr-only" aria-live="polite">{{ copied ? t("dashboard.devices.codeCopied") : "" }}</span>
</template>
