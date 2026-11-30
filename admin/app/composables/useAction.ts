export interface Notice {
    tone: "success" | "error" | "warning"
    text: string
}

/** Runs one admin mutation at a time, tracking which one is busy and the resulting notice. */
export function useAction() {
    const busy = ref("")
    const notice = ref<Notice | null>(null)

    /** Runs `task` under `key`; returns its result, or undefined when it failed (the error becomes the notice). */
    async function run<T>(key: string, task: () => Promise<T>, success?: string): Promise<T | undefined> {
        if (busy.value) return undefined
        busy.value = key
        notice.value = null
        try {
            const result = await task()
            if (success) notice.value = {tone: "success", text: success}
            return result
        } catch (failure) {
            notice.value = {tone: "error", text: errorLabel(failure)}
            return undefined
        } finally {
            busy.value = ""
        }
    }

    return {busy, notice, run}
}
