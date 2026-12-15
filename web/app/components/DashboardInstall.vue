<script setup lang="ts">
import {Download} from "lucide-vue-next"

const {t} = useI18n()
const {$installPrompt} = useNuxtApp()
const mounted = ref(false)
const canInstall = computed(() => mounted.value && Boolean($installPrompt?.value))
const standalone = ref(false)
const ios = ref(false)
const failed = ref(false)

onMounted(() => {
    mounted.value = true
    standalone.value = window.matchMedia("(display-mode: standalone)").matches || ("standalone" in navigator && navigator.standalone === true)
    ios.value = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
})

async function install() {
    const prompt = $installPrompt.value
    if (!prompt) {
        return
    }
    failed.value = false
    $installPrompt.value = undefined
    try {
        standalone.value = (await prompt.prompt()).outcome === "accepted"
    } catch {
        failed.value = true
    }
}
</script>

<template>
    <section v-if="standalone || canInstall || ios || failed" class="card">
        <div class="card-header">
            <h3>{{ t("dashboard.pwa.installTitle") }}</h3>
        </div>
        <div class="row spread">
            <p v-if="standalone" class="muted" role="status">{{ t("dashboard.pwa.installed") }}</p>
            <p v-else-if="failed" class="muted" role="status">{{ t("dashboard.pwa.installFailed") }}</p>
            <p v-else class="muted">{{ t(ios && !canInstall ? "dashboard.pwa.installIos" : "dashboard.pwa.installHelp") }}</p>
            <button v-if="!standalone && canInstall" class="button" type="button" @click="install"><Download :size="16" aria-hidden="true" /> {{ t("dashboard.pwa.install") }}</button>
        </div>
    </section>
</template>
