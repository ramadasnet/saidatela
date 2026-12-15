import type {AppPolicyOption, ChildSummary} from "../../shared/types/api"

/** Lists installed apps and preserves uninstalled apps only if they still have an enforced rule. */
export function appsWithPolicy(installed: ChildSummary["apps"], rules: {appId: string; policy: AppPolicyOption}[]): ChildSummary["apps"] {
    const known = new Map(installed.map((app) => [app.appId, app]))
    for (const {appId, policy} of rules) {
        if ((policy === "allow_always" || policy === "block") && !known.has(appId)) {
            known.set(appId, {appId, name: appId, platforms: []})
        }
    }
    return [...known.values()].sort((a, b) => a.name.localeCompare(b.name))
}
