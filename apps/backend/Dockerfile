# Backend image. The container host runs it as the worker (MODE=worker); MODE=api also works for local runs.
# Build from the repo root: docker build -f apps/backend/Dockerfile .
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm turbo run build --filter=@airtribe/backend \
 && pnpm --filter @airtribe/backend deploy --legacy --prod /out

FROM node:22-slim
WORKDIR /app
COPY --from=build /out .
ENV NODE_ENV=production MODE=worker
USER node
CMD ["node", "dist/main.js"]
