// MCP tools a parent can ask an assistant to run against their family.
import type {H3Event} from "h3"
import {z} from "zod"
import type {AuthContext} from "../auth/session"
import {childConfigPatchSchema} from "../children/config"
import {asMcpToolError, McpToolError} from "./errors"
import {toolCalls} from "./handlers"
import type {McpToolDefinition} from "./protocol"
import logger from "../../utils/logger"

const objectSchema = {type: "object"}

const childProperty = {type: "string", description: "Child's name as shown in the parents dashboard"}
const scopedDeviceProperties = {
    device: {type: "string", description: "Device name as shown in the parents dashboard, such as Jane's tablet"},
    child: {type: "string", description: "Optional child name to search within, when device names are ambiguous"}
}

// JSON schema of the child config patch, generated from the same zod schema the dashboard uses so
// the model can discover every section (daily limits, allowed hours, app policies, system blocks,
// schedules, holiday mode, NextDNS).
const childConfigJsonSchema: Record<string, unknown> = z.toJSONSchema(childConfigPatchSchema, {io: "input"})
delete childConfigJsonSchema.$schema

// Tools exposed to the assistant. Names are what the model calls.
export const mcpTools: McpToolDefinition[] = [
    {
        name: "get_screen_time",
        description:
            'How much screen time a child has used over a date range, across all of their devices. Use for questions like "How much screen time has Joe had last week?". last_week is the previous Monday–Sunday in the family timezone. last_7_days is the seven days ending today.',
        inputSchema: {
            ...objectSchema,
            properties: {
                child: childProperty,
                period: {type: "string", enum: ["today", "yesterday", "last_7_days", "last_week"], description: "Relative range in the family timezone. Ignored when from and to are set."},
                from: {type: "string", description: "Start date YYYY-MM-DD, inclusive"},
                to: {type: "string", description: "End date YYYY-MM-DD, inclusive"}
            },
            required: ["child"]
        },
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "get_app_usage",
        description: 'How much time a child spent in one app over a date range, summed across their devices. Use for questions like "How much time has Anna spent on WhatsApp yesterday?". Match the app by the name the parent uses.',
        inputSchema: {
            ...objectSchema,
            properties: {
                child: childProperty,
                app: {type: "string", description: "App name, such as WhatsApp or YouTube"},
                period: {type: "string", enum: ["today", "yesterday", "last_7_days", "last_week"]},
                from: {type: "string", description: "Start date YYYY-MM-DD, inclusive"},
                to: {type: "string", description: "End date YYYY-MM-DD, inclusive"}
            },
            required: ["child", "app"]
        },
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "block_app",
        description: 'Block an app on every device that belongs to a child. Use for requests like "Block the YouTube app on all of Jack\'s devices". The block stays until a parent changes the app policy.',
        inputSchema: {
            ...objectSchema,
            properties: {
                child: childProperty,
                app: {type: "string", description: "App name to block, such as YouTube"}
            },
            required: ["child", "app"]
        },
        annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true}
    },
    {
        name: "allow_all_apps",
        description:
            "Allow every app on one of a child's devices until the end of today in the family timezone. Use for requests like \"Allow all apps on Jane's tablet for the rest of the day\". The daily screen time limit and allowed hours still apply. Pass until as end_of_day.",
        inputSchema: {
            ...objectSchema,
            properties: {
                child: childProperty,
                device: {type: "string", description: "Device name as shown in the parents dashboard, such as Jane's tablet"},
                until: {type: "string", enum: ["end_of_day"], description: "How long apps stay allowed. Only end_of_day is supported."}
            },
            required: ["child", "device"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "get_family",
        description: "The family of the signed-in parent: name, timezone, plan and its limits, linked parents and pending invites.",
        inputSchema: {...objectSchema, properties: {}},
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "update_family",
        description: "Rename the family, change its timezone or update how long timeline events are kept (7, 14, 30, 90 or 180 days; 180 days requires Max). All limits, hours and schedules are interpreted in the family timezone.",
        inputSchema: {
            ...objectSchema,
            properties: {
                name: {type: "string", description: "New family name, up to 80 characters"},
                timezone: {type: "string", description: "IANA timezone name, such as Europe/Berlin"},
                timelineRetentionDays: {type: "integer", enum: [7, 14, 30, 90, 180], description: "How many days to keep timeline events (7, 14, 30, 90 or 180; 180 requires Max)"}
            }
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "invite_parent",
        description: "Invite another parent to the family by email, up to the plan's parent limit. Only the family owner can invite. When email is not configured the answer carries the invite link to share manually.",
        inputSchema: {
            ...objectSchema,
            properties: {
                email: {type: "string", description: "Email address of the parent to invite"}
            },
            required: ["email"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false}
    },
    {
        name: "cancel_invite",
        description: "Cancel a pending parent invite. Pass the invite id from get_family or the invited email address. Only the family owner can cancel invites.",
        inputSchema: {
            ...objectSchema,
            properties: {
                invite: {type: "string", description: "Invite id from get_family, or the invited email address"}
            },
            required: ["invite"]
        },
        annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true}
    },
    {
        name: "remove_parent",
        description: "Remove a linked parent from the family. Pass the parent's name or email as shown in get_family. Only the family owner can remove parents; the owner cannot be removed.",
        inputSchema: {
            ...objectSchema,
            properties: {
                parent: {type: "string", description: "Name or email of the parent to remove"}
            },
            required: ["parent"]
        },
        annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true}
    },
    {
        name: "list_children",
        description: "Every child of the family with their devices, today's usage and full screen time configuration.",
        inputSchema: {...objectSchema, properties: {}},
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "get_child",
        description: "One child by name, with devices, today's usage and full screen time configuration.",
        inputSchema: {
            ...objectSchema,
            properties: {child: childProperty},
            required: ["child"]
        },
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "create_child",
        description: "Add a child with the default screen time rules, up to the plan's child limit. Change the rules afterwards with update_child_config.",
        inputSchema: {
            ...objectSchema,
            properties: {
                name: {type: "string", description: "Child's name, up to 60 characters"},
                color: {type: "string", description: "Dashboard color as #RRGGBB, defaults to #2f5bea"}
            },
            required: ["name"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false}
    },
    {
        name: "update_child",
        description: "Rename a child or change its dashboard color.",
        inputSchema: {
            ...objectSchema,
            properties: {
                child: childProperty,
                name: {type: "string", description: "New name, up to 60 characters"},
                color: {type: "string", description: "New dashboard color as #RRGGBB"}
            },
            required: ["child"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "delete_child",
        description: "Delete a child together with its devices, usage history, timeline and rules. This cannot be undone.",
        inputSchema: {
            ...objectSchema,
            properties: {child: childProperty},
            required: ["child"]
        },
        annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true}
    },
    {
        name: "update_child_config",
        description:
            "Change a child's screen time rules. config is a patch: each section you pass replaces that section, sections you omit stay unchanged. Use it to set daily limits per weekday, allowed hours, per app policies (allow_always to unblock or keep an app open, block to forbid it), Settings and store blocks, schedules, locationSchedules (Max only, Android and iOS, radius in metres), holiday mode, privacyMode (true disables automatic location and non-critical timeline events) and time bonuses (bonuses: count per week or month, minutes each, maxPerDay and timeRequests, false to stop the child from asking for more time; null removes them). Custom schedules require a plan that includes them.",
        inputSchema: {
            ...objectSchema,
            properties: {
                child: childProperty,
                config: {
                    ...childConfigJsonSchema,
                    description: "Partial child configuration: each named section replaces the stored section"
                }
            },
            required: ["child", "config"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "grant_extra_time",
        description: "Give a child extra screen time for today. minutes must be one of the presets the family uses (10, 20, 30, 45 or 60 by default).",
        inputSchema: {
            ...objectSchema,
            properties: {
                child: childProperty,
                minutes: {type: "integer", description: "Extra minutes, one of the family's presets"}
            },
            required: ["child", "minutes"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false}
    },
    {
        name: "get_timeline",
        description: "The activity timeline of a child: app installs, Wi-Fi networks, VPNs, protection pauses, pairing, extra time, time bonuses and blocks. Optionally one device only.",
        inputSchema: {
            ...objectSchema,
            properties: {
                child: childProperty,
                device: {type: "string", description: "Optional device name to filter by"},
                limit: {type: "integer", description: "Maximum events to return, 1–200, default 50"},
                before: {type: "string", description: "Only events before this ISO timestamp"}
            },
            required: ["child"]
        },
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "list_notifications",
        description: "Recent dashboard notifications of the family, filtered by the parent's notification level preference (administrative changes and alerts; when set to All, also guardian code pauses, time bonuses and time requests).",
        inputSchema: {...objectSchema, properties: {}},
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "mark_notifications_read",
        description: "Mark every dashboard notification visible at the parent's notification level as read for the family.",
        inputSchema: {...objectSchema, properties: {}},
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "list_time_requests",
        description: "Extra-time requests the children made from their block screens. Each line shows the request id in brackets; pass it to approve_time_request or deny_time_request.",
        inputSchema: {
            ...objectSchema,
            properties: {
                child: {type: "string", description: "Optional child name to filter by"},
                pending_only: {type: "boolean", description: "Only requests still waiting for a decision"}
            }
        },
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "approve_time_request",
        description: "Approve a pending extra-time request, granting the minutes it asked for. Pass the request id shown by list_time_requests. Fails when the request was already decided or expired.",
        inputSchema: {
            ...objectSchema,
            properties: {
                request: {type: "string", description: "Request id from list_time_requests"}
            },
            required: ["request"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "deny_time_request",
        description: "Deny a pending extra-time request. Pass the request id shown by list_time_requests. Fails when the request was already decided or expired.",
        inputSchema: {
            ...objectSchema,
            properties: {
                request: {type: "string", description: "Request id from list_time_requests"}
            },
            required: ["request"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "list_devices",
        description: "Every device of the family with pairing status, online state, protection state and last known location.",
        inputSchema: {...objectSchema, properties: {}},
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "get_device",
        description: "One device by name, including its installed apps.",
        inputSchema: {
            ...objectSchema,
            properties: scopedDeviceProperties,
            required: ["device"]
        },
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "add_device",
        description: "Register a new device for a child, up to the plan's per-child device limit. Returns the pairing code to enter in the child app.",
        inputSchema: {
            ...objectSchema,
            properties: {
                child: childProperty,
                name: {type: "string", description: "Device name, up to 60 characters"},
                platform: {type: "string", enum: ["android", "ios", "windows", "macos"], description: "The child app's platform"}
            },
            required: ["child", "name", "platform"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false}
    },
    {
        name: "update_device",
        description: "Rename a device or move it to another child of the family.",
        inputSchema: {
            ...objectSchema,
            properties: {
                device: {type: "string", description: "Device name as shown in the parents dashboard"},
                name: {type: "string", description: "New device name, up to 60 characters"},
                child: {type: "string", description: "Child name to move the device to"}
            },
            required: ["device"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "delete_device",
        description: "Unlink and delete a device. The child app notices on its next request and removes its protections.",
        inputSchema: {
            ...objectSchema,
            properties: scopedDeviceProperties,
            required: ["device"]
        },
        annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true}
    },
    {
        name: "new_pairing_code",
        description: "Issue a fresh pairing code for a device that has not completed pairing yet.",
        inputSchema: {
            ...objectSchema,
            properties: scopedDeviceProperties,
            required: ["device"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false}
    },
    {
        name: "locate_device",
        description: "Ask a device to report its current location. The answer arrives asynchronously and shows on the family map.",
        inputSchema: {
            ...objectSchema,
            properties: scopedDeviceProperties,
            required: ["device"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "get_guardian_code",
        description: "Get the current guardian code of a device. Typed in the child app it pauses protection, even offline. Valid for a few minutes only.",
        inputSchema: {
            ...objectSchema,
            properties: scopedDeviceProperties,
            required: ["device"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false}
    },
    {
        name: "reactivate_device",
        description: "Resume the protection of a device that was paused with a guardian code.",
        inputSchema: {
            ...objectSchema,
            properties: scopedDeviceProperties,
            required: ["device"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true}
    },
    {
        name: "get_checkout_link",
        description: "Get a link to subscribe to the Plus or Max plan, or to review switching to it when already subscribed. Only the family owner can start checkout.",
        inputSchema: {
            ...objectSchema,
            properties: {
                plan: {type: "string", enum: ["plus", "max"], description: "The plan to subscribe to"}
            },
            required: ["plan"]
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false}
    },
    {
        name: "get_billing_portal_link",
        description: "Create a Stripe customer portal link to manage or cancel the family subscription. Only the family owner can open it; requires an existing billing account.",
        inputSchema: {...objectSchema, properties: {}},
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false}
    }
]

// Run one tool for the signed-in parent. Validation errors and 4xx domain failures become tool
// errors the assistant can explain; unexpected failures propagate as an internal JSON-RPC error.
export async function callMcpTool(event: H3Event, context: AuthContext, name: string, args: Record<string, unknown>): Promise<string> {
    logger.info("Mcp.tool", `User ${context.user._id}`, name)
    const call = toolCalls[name]
    if (!call) {
        throw new McpToolError(`Unknown tool: ${name}`)
    }
    try {
        return await call.run(event, context, parse(call.schema, args))
    } catch (error: unknown) {
        const toolError = asMcpToolError(error)
        if (toolError) {
            throw toolError
        }
        throw error
    }
}

// Validate tool arguments and surface the first problem, with its field path, as a tool error.
function parse(schema: z.ZodType, args: Record<string, unknown>): unknown {
    const parsed = schema.safeParse(args)
    if (!parsed.success) {
        const issue = parsed.error.issues[0]
        const path = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : ""
        throw new McpToolError(`${path}${issue?.message ?? "Invalid arguments"}`)
    }
    return parsed.data
}
