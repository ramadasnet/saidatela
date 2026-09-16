# Build and run the Chapperone web app with Bun.
FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY . .
RUN bun run nuxt prepare && bun run build

FROM oven/bun:1-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.output ./.output
COPY settings.json settings.production.json ./
EXPOSE 3000
CMD ["bun", "run", ".output/server/index.mjs"]
