// Runs the Nuxt dev server and the Cloudflare Tunnel together, stopping both when either exits.
// Tunnel hostnames come from settings.app.url: "dev.example.com" also exposes "dev-admin.example.com".
import {getSettings} from "../server/utils/settings.ts"

const port = 3010
const adminPort = 3011
const credentialsFile = ".cloudflared/credentials.json"
const configFile = ".cloudflared/config.yml"

const isLocalHost = (hostname) => hostname === "localhost" || hostname === "127.0.0.1"
const settings = getSettings()
const host = new URL(settings.app.url).hostname
const local = isLocalHost(host)

const tunnelEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("SDT_INFISICAL_")))
const commands = [
    {
        name: "website",
        command: [process.execPath, "./node_modules/.bin/nuxt", "dev", "--no-fork", "--host", "0.0.0.0", "--port", String(port)]
    }
]

if (!local && (await Bun.file(credentialsFile).exists())) {
    const configuredAdminHost = settings.admin.url ? new URL(settings.admin.url).hostname : ""
    const labels = host.split(".")
    const adminHost = configuredAdminHost ? (isLocalHost(configuredAdminHost) || configuredAdminHost === host ? "" : configuredAdminHost) : labels.length >= 3 ? [`${labels[0]}-admin`, ...labels.slice(1)].join(".") : ""
    const {TunnelID: tunnelId} = await Bun.file(credentialsFile).json()
    const adminIngress = adminHost
        ? `    - hostname: ${adminHost}
      service: http://localhost:${adminPort}
`
        : ""

    await Bun.write(
        configFile,
        `tunnel: ${tunnelId}
credentials-file: ${credentialsFile}
noTLSVerify: true
ingress:
    - hostname: ${host}
      service: http://localhost:${port}
${adminIngress}    - service: http_status:404
`
    )
    console.log(adminHost ? `[dev] Tunnel routes https://${host} -> :${port} and https://${adminHost} -> :${adminPort}` : `[dev] Tunnel routes https://${host} -> :${port}`)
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
