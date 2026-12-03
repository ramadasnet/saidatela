# Build from the repository root so the workspace lockfile is used: docker build -f admin/Dockerfile .
FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY web/package.json ./web/
COPY admin/package.json ./admin/
RUN bun install --frozen-lockfile --ignore-scripts
COPY web ./web
COPY admin ./admin
WORKDIR /app/admin
RUN bun run nuxt prepare && bun run build

FROM oven/bun:1-slim
WORKDIR /app/admin
ENV NODE_ENV=production
ENV PORT=3000
# The web settings files are the single source of truth.
ENV SDT_SETTINGS_DIR=/app/web
COPY --from=build /app/admin/.output ./.output
COPY web/settings.json /app/web/
EXPOSE 3000
CMD ["bun", ".output/server/index.mjs"]
