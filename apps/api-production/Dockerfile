# Production NestJS API image. Legacy SQLite API keeps the root Dockerfile.
FROM node:22-bookworm-slim AS build
WORKDIR /workspace

COPY apps/api-production/package.json apps/api-production/package.json
WORKDIR /workspace/apps/api-production
RUN npm install

WORKDIR /workspace
COPY db/postgres db/postgres
COPY apps/api-production apps/api-production
WORKDIR /workspace/apps/api-production

# Prisma generation needs a syntactically valid datasource URL, not a live database
# connection. The runtime container receives the real URL through secret injection.
ENV DATABASE_URL=postgresql://build:build@127.0.0.1:5432/useme?schema=public
RUN npm run build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=4200 HOST=0.0.0.0
WORKDIR /app

COPY apps/api-production/package.json ./
RUN npm install --omit=dev

COPY --from=build /workspace/apps/api-production/dist ./dist
USER node
EXPOSE 4200
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:4200/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
