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
# server/preload.ts resolves the shared settings directory to ../../web, so keep the admin and web layout intact.
COPY --from=build /app/admin/.output ./.output
COPY --from=build /app/admin/server/preload.ts ./server/preload.ts
COPY --from=build /app/admin/server/utils/infisical.ts ./server/utils/infisical.ts
COPY --from=build /app/web/server/utils/infisical.ts /app/web/server/utils/infisical.ts
COPY web/settings.json web/settings.production.json /app/web/
EXPOSE 3000
CMD ["bun", "--preload", "./server/preload.ts", ".output/server/index.mjs"]
