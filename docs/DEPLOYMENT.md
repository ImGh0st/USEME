# Deployment notes

## Local development (tested)

Node.js 22.13.0 or newer is required; no third-party npm packages are needed for the local slice.

```bash
cp .env.example .env
npm run dev
```

Open `http://localhost:4100` and `http://localhost:4100/admin`.

Provision an administrator before starting the server:

```dotenv
BOOTSTRAP_ADMIN_EMAIL=ops@example.com
BOOTSTRAP_ADMIN_PASSWORD=<at-least-14-random-characters>
```

The bootstrap process creates a new admin identity. It deliberately refuses to promote an existing non-admin user based only on an email match.

## PostgreSQL / Redis services

The legacy root application still runs SQLite. A separate, CI-tested PostgreSQL API slice can be run with the Compose production profile; it is **not** a drop-in replacement for all web/admin and operational modules.

For a local disposable environment (use a secret manager rather than shell history for shared/production hosts):

```bash
export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
export REDIS_PASSWORD="$(openssl rand -hex 32)"
export CORS_ORIGINS="https://app.example.com"
docker compose --profile production up -d --build
```

Use URL-safe random hex passwords because the Compose service builds PostgreSQL/Redis connection URLs from these values. The database and Redis host ports bind to loopback only; the API connects over the private Compose network. Put a trusted HTTPS reverse proxy in front of the API and set CORS_ORIGINS to the exact deployed web origin before any browser traffic is sent.

On the first initialization of a **new** Postgres data volume, the PostGIS image runs the SQL migrations in filename order and then imports `db/postgres/seeds/001_service_catalog.sql`. These init scripts do not rerun against an existing data volume. For an existing database, apply new migrations using a controlled, reviewed migration job and run the seed only when appropriate; never delete a live volume to force initialization.

This profile starts only `apps/api-production` (NestJS/Prisma), Postgres and Redis. It does not activate the legacy root web UI or replace its admin, media, call, travel, pooling, worker-protection, revenue, content-rights and other modules. The API also requires real runtime DATABASE_URL/REDIS_URL values (supplied by Compose here); readiness remains false until both dependencies respond.

## Legacy development container

```bash
docker build -t useme:dev .
docker run --rm -e NODE_ENV=development -p 4100:4100 -v useme-dev-data:/app/data useme:dev
```

For the separate API image, the CI workflow builds `apps/api-production/Dockerfile` with committed npm lockfiles and `npm ci`. The Compose production profile above is the local integration example; it still does not make the complete USEME platform production-ready.

The image sets `NODE_ENV=production` and serves the web client and API on port 4100. Its Docker healthcheck calls the unauthenticated `/readyz` endpoint, which only reports ready when the database probe succeeds. `/healthz` is a liveness-only probe; `/api/health` remains as a readiness-compatible alias. Configure TLS at a trusted reverse proxy, set `COOKIE_SECURE=true`, provision admin and encryption secrets from a secret manager (use at least 32 random bytes for the sensitive-data key), and apply network restrictions before exposing any endpoint publicly. The current API still refuses public production startup while the PostgreSQL runtime adapter is incomplete; the Docker image is not a public production release.

## Public legal and IP setup

The public website now includes draft Terms, Privacy, Copyright/IP, Community and Safety pages. Fill the real entity/contact environment variables and set `LEGAL_REVIEW_APPROVED=true` only after Indian counsel has reviewed the exact release scope and policies. Production startup intentionally fails closed while any are missing. Registration requires acceptance of the current Terms, Privacy Notice and Community Guidelines versions, and those acceptances are stored in the append-only consent history. The copyright intake encrypts contact/evidence fields at rest and supports admin review; it does not automatically remove content, verify legal title, deliver statutory notices or run a formal uploader counter-notice process. See `docs/IP_OWNERSHIP_AND_COPYRIGHT.md` and `docs/COPYRIGHT_REGISTRATION_PREPARATION.md` for the software copyright and separate trademark clearance steps.

## Current CI evidence (2 January 2027)

Main CI [#832](https://github.com/ImGh0st/USEME/actions/runs/53316528371) and main CodeQL [#554](https://github.com/ImGh0st/USEME/actions/runs/53316528393) passed. The separate runtime in this draft PR passed PostgreSQL integration [#825](https://github.com/ImGh0st/USEME/actions/runs/53315903093), push integration [#824](https://github.com/ImGh0st/USEME/actions/runs/53315901324), and CodeQL PR/push #547/#546. These are CI results, not a live cloud production deployment.

## Prisma Compute deployment status

The repository root is not a safe production service entry point yet: it starts the legacy SQLite API, while production refuses SQLite and the API does not yet use PostgreSQL. A separately tested NestJS/Prisma API slice is under apps/api-production/, but it does not have parity with the complete existing web/admin and operations surface. Do not change the root service's start command to that partial API. The detailed Prisma Compute build/runtime diagnosis, required environment variables, local checks and log-triage commands are in docs/PRISMA_COMPUTE_DEPLOYMENT.md.

## Required production release gates

1. Implement and validate the PostgreSQL repository/Prisma runtime; apply migrations in a controlled deployment job.
2. Add Redis-backed session throttling, job queues, socket presence and notification delivery.
3. Configure secrets, TLS, domain/origin allow-lists, HSTS, backups, point-in-time recovery and restore verification.
4. Complete SAST/SCA, dependency SBOM, DAST, ASVS/API authorization and independent penetration tests.
5. Configure payment, map, identity, messaging and AI credentials with least privilege and spend limits; run sandbox tests and failure drills.
6. Complete India legal/compliance review and each service-category licensing/insurance/consumer-protection review before activating that service.
7. Run performance, accessibility, mobile device, low-connectivity and disaster-recovery tests.
8. Build and sign Android/iOS binaries and perform store policy reviews. Microsoft Store packaging/signing is separate work.

Never enable fuel logistics, regulated professional work, healthcare, matchmaking or financial settlement workflows solely because a category is present in the catalog. Each division needs local legal, provider and safety gates.
