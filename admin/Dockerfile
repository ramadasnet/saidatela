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
RUN bun build --target=bun ./server/preload.ts --outfile=./server/preload.mjs

FROM oven/bun:1-slim
WORKDIR /app/admin
ENV NODE_ENV=production
ENV PORT=3000
# server/preload.ts resolves the shared settings directory to ../../web, so keep the admin and web layout intact.
COPY --from=build /app/admin/.output ./.output
COPY --from=build /app/admin/server/preload.mjs ./server/preload.mjs
COPY web/settings.json /app/web/
EXPOSE 3000
CMD ["bun", "--preload", "./server/preload.mjs", ".output/server/index.mjs"]
