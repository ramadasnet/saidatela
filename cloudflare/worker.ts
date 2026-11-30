// Cloudflare Worker in front of a Saidatela app (web or admin), which runs as a Cloudflare Container; wrangler.jsonc
// picks web/Dockerfile, wrangler.admin.jsonc admin/Dockerfile. Every request goes to a single container instance.
// Deployed on each v* Git tag by .github/workflows/deploy.yml.
import {Container, getContainer} from "@cloudflare/containers"

interface Env {
    APP: DurableObjectNamespace<Saidatela>
    [key: string]: unknown
}

// Durable Object running the web container.
export class Saidatela extends Container<Env> {
    defaultPort = 3000
    sleepAfter = "2h"

    constructor(ctx: DurableObjectState<{}>, env: Env) {
        super(ctx, env)
        // Worker secrets prefixed with SDT_ (Infisical credentials or direct setting overrides) are passed to the app.
        const settings = Object.entries(env).filter((entry): entry is [string, string] => entry[0].startsWith("SDT_") && typeof entry[1] === "string")
        // Only this container trusts X-Forwarded-For, which the Worker below always overwrites with the visitor IP.
        // Direct Bun or Docker deployments keep the default (false), so callers cannot spoof their IP there.
        this.envVars = {...Object.fromEntries(settings), APP_ENV: "production", NODE_ENV: "production", SDT_rateLimit_trustProxy: "true"}
    }
}

// Same container behaviour for the admin site, named separately so each app is identifiable in the Cloudflare dashboard.
export class SaidatelaAdmin extends Saidatela {}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        // The container trusts X-Forwarded-For (SDT_rateLimit_trustProxy above), so it must only ever hold the visitor IP.
        const headers = new Headers(request.headers)
        headers.set("x-forwarded-for", request.headers.get("cf-connecting-ip") || "")
        return getContainer(env.APP).fetch(new Request(request, {headers}))
    }
}
