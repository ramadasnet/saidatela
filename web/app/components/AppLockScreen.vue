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
// Leaving the lock signs out on this device, so the guardian confirms what is lost first. The obscured
// dashboard stays hidden and its forms cannot be saved from here.
const confirmRecovery = ref<{unsaved: boolean; push: boolean}>()
const cancelButton = ref<HTMLButtonElement>()
let preparedAt = 0
let requested = false

// Cancel is the safe default when the confirmation opens.
watch(cancelButton, (button) => button?.focus())

async function prepare() {
    requested = true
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

// Asking for options revokes the session's lease and replaces its challenge, so a lock screen in a background
// tab waits until it is shown and cannot invalidate the one the guardian is using.
function refreshIfStale() {
    if (document.hidden || busy.value) {
        return
    }
    if (!requested || (!loading.value && options.value && appLockOptionsStale(preparedAt))) {
        void prepare()
    }
}

async function unlock() {
    failed.value = false
    if (!options.value || appLockOptionsStale(preparedAt)) {
        return prepare()
    }
    busy.value = true
    let verified = false
    try {
        const credential = await startAuthentication({optionsJSON: options.value})
        const {user} = await api<{user: SessionUser}>(appLockEndpoint, {method: "POST", body: {action: "unlock", credential}})
        auth.setUser(user)
        announceAppLock("unlocked")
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

async function askRecovery() {
    busy.value = true
    failed.value = false
    const unsaved = useUnsavedChanges().hasUnsavedChanges()
    const push = Boolean(await currentPushSubscription().catch(() => null))
    confirmRecovery.value = {unsaved, push}
    busy.value = false
}

async function recover() {
    busy.value = true
    failed.value = false
    try {
        await auth.recoverWithEmail(target)
    } catch {
        failed.value = true
        confirmRecovery.value = undefined
        busy.value = false
    }
}

let refreshTimer: number
onMounted(() => {
    refreshIfStale()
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
            <div v-if="confirmRecovery" class="app-unlock-confirm" role="alertdialog" aria-labelledby="app-unlock-recover-title" aria-describedby="app-unlock-recover-help">
                <h2 id="app-unlock-recover-title">{{ t("dashboard.pwa.recoverTitle") }}</h2>
                <div id="app-unlock-recover-help" class="app-unlock-confirm-text">
                    <p>{{ t("dashboard.pwa.recoverHelp") }}</p>
                    <p v-if="confirmRecovery.unsaved">{{ t("dashboard.pwa.recoverUnsaved") }}</p>
                    <p v-if="confirmRecovery.push">{{ t("dashboard.pwa.recoverPush") }}</p>
                </div>
                <button class="button button-danger" type="button" :disabled="busy" @click="recover">{{ t("dashboard.pwa.recoverConfirm") }}</button>
                <button ref="cancelButton" class="button" type="button" :disabled="busy" @click="confirmRecovery = undefined">{{ t("dashboard.actions.cancel") }}</button>
            </div>
            <template v-else>
                <button class="button button-primary" type="button" :disabled="busy || loading" @click="unlock">
                    {{ t(loading ? "common.loading" : options ? "dashboard.pwa.unlock" : "dashboard.actions.retry") }}
                </button>
                <button class="button" type="button" :disabled="busy" @click="askRecovery">{{ t("dashboard.pwa.unlockFallback") }}</button>
            </template>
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
.app-unlock-confirm {
    display: grid;
    gap: 10px;
    width: 100%;
}
.app-unlock-confirm h2 {
    margin: 0;
    font-size: 1.15rem;
}
.app-unlock-confirm-text {
    display: grid;
    gap: 6px;
}
</style>
