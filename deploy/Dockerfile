# RoofUs hosted image: web UI (Vite) + protected API (Fastify/TypeScript) + PostgreSQL client tools.
# Build context is the repository root:  docker compose -f deploy/compose.yaml build
FROM node:24-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public
COPY docs ./docs
COPY db ./db
COPY tools ./tools
RUN npm run build

FROM node:24-alpine AS api
WORKDIR /app
COPY services/roof-api/package.json services/roof-api/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY services/roof-api/tsconfig.json ./
COPY services/roof-api/src ./src
COPY services/roof-api/scripts ./scripts
COPY services/roof-api/tests ./tests
RUN npm run build

FROM node:24-alpine AS runtime
ARG ROOF_BUILD_PHASE
RUN apk add --no-cache postgresql16-client bash curl coreutils
WORKDIR /app
ENV NODE_ENV=production ROOF_API_PORT=8787 ROOF_WEB_ROOT=/app/web ROOF_PG_BIN=/usr/bin
COPY services/roof-api/package.json services/roof-api/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=api /app/dist ./dist
COPY services/roof-api/src/db/migrations ./src/db/migrations
COPY --from=web /src/dist ./web
COPY deploy/backup.sh deploy/restore-verify.sh ./ops/
RUN chmod +x ops/*.sh && mkdir -p /backups && chown -R node:node /app /backups
RUN printf '%s' "$ROOF_BUILD_PHASE" > /app/dist/src/http/build-phase.txt
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD curl -fsS http://127.0.0.1:8787/health || exit 1
CMD ["node","dist/src/server.js"]
