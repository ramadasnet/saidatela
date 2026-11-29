VERSION:= $(shell date '+%y.%-V%u.1%H%M')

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

# Run the app locally (dev server with hot reload)
# Short TMPDIR avoids the macOS socket path limit hit by the Nuxt Vite Node IPC socket.
dev:
	TMPDIR=/tmp bun run dev

# Run the production build locally
start: build
	bun run start

# Docker build (the context is the repository root, for the workspace lockfile)
docker-build:
	docker build -f Dockerfile -t saidatela/admin ..

# Deploy to Cloudflare Containers directly from this machine (needs Docker and a wrangler login)
# Releases are tagged with `make deploy` in web/, which deploys both the web app and the admin site.
deploy-local:
	cd ../cloudflare && bun install --frozen-lockfile && bunx wrangler deploy -c wrangler.admin.jsonc

# Update dependencies (within their semver ranges) and set new version
update:
	bun update
	npm pkg set version=$(VERSION)
	bun run check

.PHONY: clean install build check typecheck test format dev start docker-build deploy-local update
