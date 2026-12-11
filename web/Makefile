VERSION:= $(shell date '+%g %V %u %H %M' | awk '{print $$1"."($$2+0)$$3"."($$4*100+$$5)}')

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
	TMPDIR=/tmp bun ./scripts/dev.mjs

# Run the production build locally
start: build
	bun run start

# Docker build (the context is the repository root, for the workspace lockfile)
docker-build:
	docker build -f Dockerfile -t saidatela/web ..

# Manually rerun the release workflow on remote master (normally triggered by pushes to master).
deploy:
	gh workflow run deploy.yml --ref master

# Deploy to Cloudflare Containers directly from this machine (needs Docker and a wrangler login)
deploy-local:
	cd ../cloudflare && bun install --frozen-lockfile && bunx wrangler deploy

# Deploy the Cloudflare cron Worker with the triggers from settings jobs.schedules (APP_ENV defaults to production)
cron-deploy:
	APP_ENV=$${APP_ENV:-production} bun ./scripts/cron-deploy.mjs

# Update dependencies (within their semver ranges) and set new version
update:
	bun update
	npm pkg set version=$(VERSION)
	bun run check

.PHONY: clean install build check typecheck test format dev start docker-build cron-deploy deploy deploy-local update
