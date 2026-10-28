// Passed to Bun with --preload by the dev, start and Docker commands, so secrets are set before settings are read.
// A parent process may have already loaded the secrets and passed them down in the environment
// (scripts/dev.mjs spawns the dev server as a child); the loaded-keys marker makes the preload idempotent.
import {infisicalLoadedKeysEnv, loadInfisicalSecrets} from "./utils/infisical"

if (!process.env[infisicalLoadedKeysEnv]) {
    const loadedKeys = await loadInfisicalSecrets()
    if (process.env.SDT_INFISICAL_CLIENT_ID) {
        process.env[infisicalLoadedKeysEnv] = JSON.stringify(loadedKeys)
    }
}
