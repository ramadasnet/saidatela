// Plan helpers shared by the dashboard and the server.
import type {PlanId} from "./types/domain"

export const planIds: PlanId[] = ["free", "plus", "max"]

// Human friendly summary of what a plan allows, used by the pricing and features pages.
export function planFeatureList(limits: {parents: number; children: number; devicesPerChild: number; customSchedules: boolean; mcp: boolean}): string[] {
    const plural = (count: number, singular: string, many: string) => `${count} ${count === 1 ? singular : many}`
    return [
        plural(limits.parents, "parent account", "linked parent accounts"),
        plural(limits.children, "child", "children"),
        `${plural(limits.devicesPerChild, "device", "devices")} per child`,
        limits.customSchedules ? "Custom schedules" : "No custom schedules",
        limits.mcp ? "MCP server for AI assistants" : "No MCP server",
        "Screen time, app policies, holiday mode",
        "Location requests and activity timeline"
    ]
}

// Whether a plan upgrade is required to move from `current` to the plan that satisfies `required`.
export function isPlanAtLeast(current: PlanId, required: PlanId): boolean {
    return planIds.indexOf(current) >= planIds.indexOf(required)
}
