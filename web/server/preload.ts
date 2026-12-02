// Passed to Bun with --preload by the dev, start and Docker commands, so secrets are set before settings are read.
// A parent process may have already loaded the secrets and passed them down in the environment
// (scripts/dev.mjs spawns the dev server as a child); the loaded-keys marker makes the preload idempotent.
import {preloadInfisical} from "./utils/infisical"

await preloadInfisical()
