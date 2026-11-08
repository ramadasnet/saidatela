// Live plan prices loaded from the Creem products at startup (see refreshPlanPrices). The
// priceEur values in settings stay the fallback for products that could not be fetched or are
// not priced in EUR. Kept free of imports from the rest of billing so entitlement can read it.
import type {PlanId} from "~~/shared/types/domain"

const prices = new Map<PlanId, number>()

// The plan's yearly price in EUR: the live Creem price when loaded, otherwise `fallback`.
export function planPriceEur(plan: PlanId, fallback: number): number {
    return prices.get(plan) ?? fallback
}

// Record a live price (Creem cents already converted to EUR).
export function setPlanPriceEur(plan: PlanId, priceEur: number): void {
    prices.set(plan, priceEur)
}

// Drop the cached prices (tests only).
export function resetPlanPrices(): void {
    prices.clear()
}
