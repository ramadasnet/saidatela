// Promise based replacement of `window.confirm`, rendered by <ConfirmDialog> in the app shell.
export interface ConfirmRequest {
    title: string
    message: string
    danger?: boolean
}

// Only set from client side event handlers, so sharing it at module level is safe during SSR.
const pending = shallowRef<(ConfirmRequest & {resolve: (ok: boolean) => void}) | null>(null)

export function useConfirm() {
    function confirm(request: ConfirmRequest): Promise<boolean> {
        pending.value?.resolve(false)
        return new Promise((resolve) => (pending.value = {...request, resolve}))
    }

    function settle(ok: boolean) {
        pending.value?.resolve(ok)
        pending.value = null
    }

    return {pending: readonly(pending), confirm, settle}
}
