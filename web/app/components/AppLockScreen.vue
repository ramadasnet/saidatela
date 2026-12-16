<script setup lang="ts">
import {startAuthentication, type PublicKeyCredentialRequestOptionsJSON} from "@simplewebauthn/browser"
import {LockKeyhole} from "lucide-vue-next"
import type {SessionUser} from "~~/shared/types/api"

const {target} = defineProps<{target: string}>()
const emit = defineEmits<{unlocked: []}>()
const {t} = useI18n()
const auth = useAuthStore()
const options = shallowRef<PublicKeyCredentialRequestOptionsJSON>()
const loading = ref(true)
const busy = ref(false)
const failed = ref(false)
const refreshAfter = 4 * 60_000
let preparedAt = 0

async function prepare() {
    loading.value = true
    options.value = undefined
    try {
        const {authentication} = await api<{authentication: PublicKeyCredentialRequestOptionsJSON}>(appLockEndpoint, {method: "POST", body: {action: "unlock-options"}})
        options.value = authentication
        preparedAt = Date.now()
    } catch {
        failed.value = true
    } finally {
        loading.value = false
    }
}

function refreshIfStale() {
    if (!document.hidden && !busy.value && !loading.value && options.value && Date.now() - preparedAt >= refreshAfter) {
        void prepare()
    }
}

async function unlock() {
    failed.value = false
    if (!options.value || Date.now() - preparedAt >= refreshAfter) {
        return prepare()
    }
    busy.value = true
    let verified = false
    try {
        const credential = await startAuthentication({optionsJSON: options.value})
        const {user} = await api<{user: SessionUser}>(appLockEndpoint, {method: "POST", body: {action: "unlock", credential}})
        auth.setUser(user)
        verified = true
    } catch {
        failed.value = true
        await prepare()
    } finally {
        busy.value = false
    }
    if (verified) {
        emit("unlocked")
    }
}

async function recover() {
    busy.value = true
    failed.value = false
    try {
        await auth.recoverWithEmail(target)
    } catch {
        failed.value = true
        busy.value = false
    }
}

let refreshTimer: number
onMounted(() => {
    void prepare()
    document.addEventListener("visibilitychange", refreshIfStale)
    refreshTimer = window.setInterval(refreshIfStale, 30_000)
})
onBeforeUnmount(() => {
    document.removeEventListener("visibilitychange", refreshIfStale)
    window.clearInterval(refreshTimer)
})
</script>

<template>
    <main class="shell app-unlock">
        <section class="card app-unlock-card" aria-labelledby="app-unlock-title">
            <div class="brand"><BrandMark /><BrandWordmark /></div>
            <LockKeyhole :size="28" aria-hidden="true" />
            <h1 id="app-unlock-title">{{ t("dashboard.pwa.lockedTitle") }}</h1>
            <p class="muted">{{ t("dashboard.pwa.lockedHelp") }}</p>
            <p v-if="failed" class="alert alert-warn" role="alert">{{ t("dashboard.pwa.lockFailed") }}</p>
            <button class="button button-primary" type="button" :disabled="busy || loading" @click="unlock">
                {{ t(loading ? "common.loading" : options ? "dashboard.pwa.unlock" : "dashboard.actions.retry") }}
            </button>
            <button class="button" type="button" :disabled="busy" @click="recover">{{ t("dashboard.pwa.unlockFallback") }}</button>
        </section>
    </main>
</template>

<style scoped>
.app-unlock {
    display: grid;
    place-items: center;
    min-height: 100dvh;
    padding-block: 24px;
}
.app-unlock-card {
    display: grid;
    justify-items: start;
    gap: 14px;
    width: min(100%, 420px);
}
.app-unlock-card h1 {
    margin: 0;
    font-size: 1.65rem;
}
.app-unlock-card p {
    margin: 0;
}
.app-unlock-card button {
    width: 100%;
}
</style>
