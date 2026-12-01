// Buy a paid plan: opens the checkout, or asks before changing (and charging) a running subscription.
import type {CheckoutResponse, PlanLimits} from "~~/shared/types/api"
import type {PlanId} from "~~/shared/types/domain"

// Returns a function that answers true when a running subscription was changed. `run` tracks the busy and error state of the page.
export function useCheckout(run: <T>(action: () => Promise<T>) => Promise<T | undefined>) {
    const {t, locale, price} = useI18n()
    const {confirm} = useConfirm()
    const post = (plan: PlanId, confirmed: boolean) => run(() => api<CheckoutResponse>("/api/billing/checkout", {method: "POST", body: {plan, confirm: confirmed}}))

    return async (plan: Exclude<PlanId, "free">, limits: PlanLimits): Promise<boolean> => {
        const result = await post(plan, false)
        if (result && "url" in result) {
            window.location.href = result.url
        }
        if (!result || !("change" in result)) {
            return false
        }
        const {dueNow, currency} = result.change
        const params = {plan: limits.name, amount: new Intl.NumberFormat(locale.value, {style: "currency", currency}).format(dueNow), price: t("common.time.perYear", {price: price(limits.priceEur)})}
        const message = t(dueNow > 0 ? "dashboard.family.changeConfirmCharge" : "dashboard.family.changeConfirmCredit", params)
        if (!(await confirm({title: t("dashboard.family.changeTitle", params), message, action: t("dashboard.family.changeAction", params)}))) {
            return false
        }
        const changed = await post(plan, true)
        return Boolean(changed && "changed" in changed)
    }
}
