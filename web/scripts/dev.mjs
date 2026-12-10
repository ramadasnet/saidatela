// Runs the Nuxt dev server and the Cloudflare Tunnel together, stopping both when either exits.
// Tunnel hostnames come from settings.app.url: "dev.example.com" also exposes "dev-admin.example.com".
import {getSettings} from "../server/utils/settings.ts"

const port = 3010
const adminPort = 3011
const credentialsFile = ".cloudflared/credentials.json"
const configFile = ".cloudflared/config.yml"

const host = new URL(getSettings().app.url).hostname
const local = host === "localhost" || host === "127.0.0.1"

const tunnelEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("SDT_INFISICAL_")))
const commands = [
    {
        name: "website",
        command: [process.execPath, "./node_modules/.bin/nuxt", "dev", "--no-fork", "--host", "0.0.0.0", "--port", String(port)]
    }
]

if (!local && (await Bun.file(credentialsFile).exists())) {
    const [subdomain, ...domain] = host.split(".")
    const adminHost = [`${subdomain}-admin`, ...domain].join(".")
    const {TunnelID: tunnelId} = await Bun.file(credentialsFile).json()

    await Bun.write(
        configFile,
        `tunnel: ${tunnelId}
credentials-file: ${credentialsFile}
noTLSVerify: true
ingress:
    - hostname: ${host}
      service: http://localhost:${port}
    - hostname: ${adminHost}
      service: http://localhost:${adminPort}
    - service: http_status:404
`
    )
    console.log(`[dev] Tunnel routes https://${host} -> :${port} and https://${adminHost} -> :${adminPort}`)
    commands.push({
        name: "cloudflared",
        command: ["cloudflared", "tunnel", "--config", configFile, "run"],
        env: tunnelEnv
    })
} else {
    console.log("[dev] Tunnel disabled (SDT_app_url is local or .cloudflared/credentials.json is missing)")
}

const children = []
let stopping = false
let receivedSignal

function stopChildren(signal = "SIGTERM") {
    if (stopping) return
    stopping = true
    for (const child of children) child.process.kill(signal)
}

for (const entry of commands) {
    try {
        console.log(`[dev] Starting ${entry.name}`)
        children.push({name: entry.name, process: Bun.spawn(entry.command, {stdin: "inherit", stdout: "inherit", stderr: "inherit", ...(entry.env ? {env: entry.env} : {})})})
    } catch (error) {
        console.error(`[dev] Could not start ${entry.name}:`, error)
        stopChildren()
        process.exitCode = 1
        break
    }
}

process.once("SIGINT", () => {
    receivedSignal = "SIGINT"
    stopChildren()
})
process.once("SIGTERM", () => {
    receivedSignal = "SIGTERM"
    stopChildren()
})

if (children.length) {
    const firstExit = await Promise.race(children.map(async (child) => ({child, code: await child.process.exited})))
    if (!stopping) {
        console.error(`[dev] ${firstExit.child.name} exited with code ${firstExit.code}; stopping remaining services`)
        stopChildren()
    }
    await Promise.all(children.map((child) => child.process.exited))
    process.exitCode = receivedSignal ? (receivedSignal === "SIGINT" ? 130 : 143) : firstExit.code || 1
}
