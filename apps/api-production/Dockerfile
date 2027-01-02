# PostgreSQL-backed NestJS API image. The root Dockerfile remains the legacy
# SQLite development application; do not deploy that image as a PostgreSQL service.
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install --yes --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace

COPY apps/api-production/package.json apps/api-production/package-lock.json ./apps/api-production/
WORKDIR /workspace/apps/api-production
RUN npm ci --no-audit --no-fund

WORKDIR /workspace
COPY db/postgres db/postgres
COPY apps/api-production apps/api-production
WORKDIR /workspace/apps/api-production

# Prisma generation needs a syntactically valid datasource URL, not a live
# database connection. The runtime container receives the real URL via secrets.
ENV DATABASE_URL=postgresql://build:build@127.0.0.1:5432/useme?schema=public
RUN npm run build

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install --yes --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=4200 HOST=0.0.0.0 PRIVATE_ATTACHMENT_DIR=/var/lib/useme/private-attachments
WORKDIR /app

COPY apps/api-production/package.json apps/api-production/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=build /workspace/apps/api-production/dist ./dist
RUN mkdir -p /var/lib/useme/private-attachments && chown -R node:node /var/lib/useme
USER node
EXPOSE 4200
CMD ["node", "dist/main.js"]
