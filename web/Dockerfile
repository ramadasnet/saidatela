# Build from the repository root so the workspace lockfile is used: docker build -f web/Dockerfile .
FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY web/package.json ./web/
COPY admin/package.json ./admin/
RUN bun install --frozen-lockfile --ignore-scripts
COPY web ./web
WORKDIR /app/web
RUN bun run nuxt prepare && bun run build

FROM oven/bun:1-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/web/.output ./.output
COPY --from=build /app/web/server/preload.ts ./server/preload.ts
COPY --from=build /app/web/server/utils/infisical.ts ./server/utils/infisical.ts
COPY web/settings.json web/settings.production.json ./
EXPOSE 3000
CMD ["bun", "--preload", "./server/preload.ts", ".output/server/index.mjs"]
