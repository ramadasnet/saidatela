import {startRegistration, type PublicKeyCredentialCreationOptionsJSON} from "@simplewebauthn/browser"

export function useAppLockSetup() {
    const auth = useAuthStore()
    const supported = useState<boolean | null>("app-lock-supported", () => null)
    const options = useState<PublicKeyCredentialCreationOptionsJSON | undefined>("app-lock-registration-options")
    const preparedAt = useState("app-lock-registration-time", () => 0)
    const busy = useState("app-lock-setup-busy", () => false)
    const failed = useState("app-lock-setup-failed", () => false)

    async function detect() {
        if (supported.value !== null) {
            return
        }
        const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & {standalone?: boolean}).standalone === true
        supported.value = standalone && ((await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.().catch(() => false)) ?? false)
    }

    async function prepare() {
        if (busy.value || !supported.value || auth.appLockEnabled || (options.value && !appLockOptionsStale(preparedAt.value))) {
            return
        }
        busy.value = true
        failed.value = false
        options.value = undefined
        try {
            const {registration} = await api<{registration: PublicKeyCredentialCreationOptionsJSON}>(appLockEndpoint, {method: "POST", body: {action: "register-options"}})
            options.value = registration
            preparedAt.value = Date.now()
        } catch {
            failed.value = true
        } finally {
            busy.value = false
        }
    }

    async function toggle() {
        if (busy.value) {
            return
        }
        if (!auth.appLockEnabled && (!options.value || appLockOptionsStale(preparedAt.value))) {
            return prepare()
        }
        busy.value = true
        failed.value = false
        try {
            if (auth.appLockEnabled) {
                await api(appLockEndpoint, {method: "POST", body: {action: "disable"}})
                auth.appLockEnabled = false
                announceAppLock("disabled")
            } else if (options.value) {
                const credential = await startRegistration({optionsJSON: options.value})
                await api(appLockEndpoint, {method: "POST", body: {action: "register", credential}})
                auth.appLockEnabled = true
                announceAppLock("enabled")
            }
        } catch {
            failed.value = true
        } finally {
            options.value = undefined
            busy.value = false
        }
        if (!auth.appLockEnabled) {
            const showFailure = failed.value
            await prepare()
            failed.value ||= showFailure
        }
    }

    return {supported, busy, failed, options, detect, prepare, toggle}
}
