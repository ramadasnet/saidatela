export interface ConfirmOptions {
    title: string
    message: string
    confirmLabel?: string
    danger?: boolean
    // When set, the confirm button stays disabled until the admin types exactly this text.
    typeToConfirm?: string
}

interface ConfirmRequest extends ConfirmOptions {
    resolve: (confirmed: boolean) => void
}

// Only set from click handlers in the browser, so a module-level ref is safe here.
const request = shallowRef<ConfirmRequest | null>(null)

/** Asks for confirmation through the single <ConfirmDialog> mounted by the layout; resolves to true when confirmed. */
export function useConfirm() {
    function confirm(options: ConfirmOptions) {
        request.value?.resolve(false)
        return new Promise<boolean>((resolve) => {
            request.value = {...options, resolve}
        })
    }

    function settle(confirmed: boolean) {
        request.value?.resolve(confirmed)
        request.value = null
    }

    return {confirm, request: readonly(request), settle}
}
