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
RUN bun build --target=bun ./server/preload.ts --outfile=./server/preload.mjs

FROM oven/bun:1-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/web/.output ./.output
COPY --from=build /app/web/server/preload.mjs ./server/preload.mjs
COPY web/settings.json ./
EXPOSE 3000
CMD ["bun", "--preload", "./server/preload.mjs", ".output/server/index.mjs"]
