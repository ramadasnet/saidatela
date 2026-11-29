// Preloaded by bun before anything else (bunfig.toml): point SetMeUp at the web app's settings,
// like server/preload.ts does for the dev server and the container, so tests run without the Infisical preload.
import path from "node:path"

process.env.SDT_SETTINGS_DIR ||= path.resolve(import.meta.dir, "../../web")
