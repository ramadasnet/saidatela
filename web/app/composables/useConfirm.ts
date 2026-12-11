// Promise based replacement of `window.confirm`, rendered by <ConfirmDialog> in the app shell.
import type {ChildSummary} from "~~/shared/types/api"

export interface ConfirmRequest {
    title: string
    message: string
    danger?: boolean
    // Label of the confirm button, the title by default.
    action?: string
    // Text the user must type (ignoring case and surrounding spaces) before the confirm button unlocks, with its field label.
    typeToConfirm?: {text: string; label: string}
}

// Only set from client side event handlers, so sharing it at module level is safe during SSR.
const pending = shallowRef<(ConfirmRequest & {resolve: (ok: boolean) => void}) | null>(null)

export function useConfirm() {
    const {t} = useI18n()

    function confirm(request: ConfirmRequest): Promise<boolean> {
        pending.value?.resolve(false)
        return new Promise((resolve) => (pending.value = {...request, resolve}))
    }

    function settle(ok: boolean) {
        pending.value?.resolve(ok)
        pending.value = null
    }

    // Giving extra time to a child who already used every time bonus of the period needs a confirmation.
    async function confirmExtraTime(child: ChildSummary): Promise<boolean> {
        if (child.bonuses?.remaining !== 0) {
            return true
        }
        const message = child.bonuses.period === "week" ? "dashboard.bonuses.usedUpWeek" : "dashboard.bonuses.usedUpMonth"
        return confirm({title: t("dashboard.bonuses.usedUpTitle"), message: t(message, {name: child.name}), action: t("dashboard.bonuses.giveAnyway")})
    }

    return {pending: readonly(pending), confirm, confirmExtraTime, settle}
}
