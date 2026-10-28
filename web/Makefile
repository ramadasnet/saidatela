# Clean compiled resources and dependencies
clean:
	rm -rf ./.nuxt
	rm -rf ./.output
	rm -rf ./node_modules

# Install dependencies (uses the workspace lockfile at the repo root)
install:
	bun install --frozen-lockfile

# Compile and build resources
build:
	bun run build

# Run type checking and tests
check:
	bun run check

# Run type checking only
typecheck:
	bun run typecheck

# Run tests only
test:
	bun run test

# Format the code with Prettier
format:
	cd .. && bun run format

# Run the app locally (dev server with hot reload) and the Cloudflare Tunnel for settings.app.url
# Short TMPDIR avoids the macOS socket path limit hit by the Nuxt Vite Node IPC socket.
dev:
	TMPDIR=/tmp bun --preload ./server/preload.ts ./scripts/dev.mjs

# Run the production build locally
start: build
	bun run start

# Docker build
docker-build:
	docker build -t saidatela/web .

# Deploy the Cloudflare cron Worker with the triggers from settings jobs.schedules (APP_ENV defaults to production)
cron-deploy:
	APP_ENV=$${APP_ENV:-production} bun --preload ./server/preload.ts ./scripts/cron-deploy.mjs

# Update dependencies (within their semver ranges) and set new version
update:
	bun update
	npm pkg set version=$(shell date '+%y.%-V%u.1%H%M')
	bun run check

.PHONY: clean install build check typecheck test format dev start docker-build cron-deploy update
