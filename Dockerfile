# syntax=docker/dockerfile:1.7
FROM node:24-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/fixtures/package.json packages/fixtures/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY . .
ARG APP_VERSION=dev
ARG COMMIT_SHA=
ARG BUILD_DATE=
RUN VITE_COMMIT_SHA="${COMMIT_SHA:-${APP_VERSION##*+}}" VITE_BUILD_DATE="${BUILD_DATE}" \
    pnpm --filter @pcaa/server --filter @pcaa/web build

FROM node:24-alpine AS runtime
RUN apk add --no-cache git openssh-client tini
WORKDIR /app
COPY --from=build /src/apps/server/dist/server.mjs ./server/server.mjs
COPY --from=build /src/apps/web/dist ./web
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    PORT=8080 \
    HOST=0.0.0.0 \
    STATIC_DIR=/app/web \
    DATA_DIR=/data \
    REPORTS_URL=http://totum-crashlog:9140
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "/app/server/server.mjs"]
