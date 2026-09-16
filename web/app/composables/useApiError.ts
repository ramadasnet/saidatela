// Extract a readable message from a failed $fetch call.
export function apiErrorMessage(error: unknown, fallback = "Something went wrong"): string {
    if (error && typeof error === "object") {
        const data = (error as {data?: {statusMessage?: string; message?: string}}).data
        if (data?.statusMessage) {
            return data.statusMessage
        }
        if (data?.message) {
            return data.message
        }
        if ("statusMessage" in error && typeof error.statusMessage === "string") {
            return error.statusMessage
        }
        if ("message" in error && typeof error.message === "string") {
            return error.message
        }
    }
    return fallback
}

// Call the API with a plain string URL, avoiding the deep typed-route inference of $fetch for dynamic paths.
export function api<T = {ok: boolean}>(url: string, options?: {method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; query?: Record<string, unknown>}): Promise<T> {
    const path: string = url
    return $fetch<T>(path, options as never) as Promise<T>
}

// Run an API call while tracking a busy flag and an error message.
export function useApiAction() {
    const busy = ref(false)
    const error = ref("")
    const success = ref("")

    async function run<T>(action: () => Promise<T>, successMessage = ""): Promise<T | undefined> {
        busy.value = true
        error.value = ""
        success.value = ""
        try {
            const result = await action()
            success.value = successMessage
            return result
        } catch (cause) {
            error.value = apiErrorMessage(cause)
            return undefined
        } finally {
            busy.value = false
        }
    }

    return {busy, error, success, run}
}
