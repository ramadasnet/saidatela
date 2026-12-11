// Cloudflare Worker in front of the Saidatela web app, which runs as a Cloudflare Container built from web/Dockerfile.
// Every request goes to a single container instance.
// Deployed on pushes to master (and v* Git tags on master) by .github/workflows/deploy.yml.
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
        // Pass SDT_ settings and the optional runtime Cloudflare token to the app.
        const settings = Object.entries(env).filter((entry): entry is [string, string] => (entry[0].startsWith("SDT_") || entry[0] === "CLOUDFLARE_API_TOKEN") && typeof entry[1] === "string")
        // Only this container trusts X-Forwarded-For, which the Worker below always overwrites with the visitor IP.
        // Direct Bun or Docker deployments keep the default (false), so callers cannot spoof their IP there.
        this.envVars = {...Object.fromEntries(settings), APP_ENV: "production", NODE_ENV: "production", SDT_rateLimit_trustProxy: "true"}
    }
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        // The container trusts X-Forwarded-For (SDT_rateLimit_trustProxy above), so it must only ever hold the visitor IP.
        const headers = new Headers(request.headers)
        headers.set("x-forwarded-for", request.headers.get("cf-connecting-ip") || "")
        // Country of the visitor IP, which decides whether the Impressum is shown.
        headers.set("cf-ipcountry", (request.cf?.country as string | undefined) || "")
        return getContainer(env.APP).fetch(new Request(request, {headers}))
    }
}
