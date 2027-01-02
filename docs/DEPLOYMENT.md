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

On a host with Docker Compose:

```bash
export POSTGRES_PASSWORD='<strong-secret>'
export REDIS_PASSWORD='<different-strong-secret>'
docker compose up -d postgres redis
```

The PostGIS container executes SQL files in `db/postgres/migrations/` on first database initialization. The checked-in SQL creates the extended relational schema and geospatial indexes. Main CI #832 verifies clean migrations and Prisma schema/client checks.

A separate NestJS/Prisma PostgreSQL runtime exists only on draft PR [#21](https://github.com/ImGh0st/USEME/pull/21). Its API integration workflow passed live Postgres/Redis smoke tests, but it does not replace the root SQLite API or cover every existing route/client. Do **not** point the main app at a PostgreSQL URL, merge the draft as a production cutover, or remove SQLite as a shortcut.

## Separate PostgreSQL API runtime (integration only; not a public release)

The `apps/api-production/Dockerfile` and production Compose profile are maintained in draft PR #21. The profile requires PostgreSQL and Redis credentials, HTTPS `CORS_ORIGINS`, and a randomly generated `SENSITIVE_DATA_KEY` of at least 32 bytes. The image and live integration test passed in PR CI #825. This is a tested integration environment, not an approved production deployment: full root-domain parity, connected clients, real provider contracts, data migration/rollback, backup/restore, monitoring and independent security verification remain open.

## Container image

```bash
docker build -t useme:dev .
# Local-only container execution; production mode remains blocked until PostgreSQL runtime parity is complete.
docker run --rm -e NODE_ENV=development -p 4100:4100 -v useme-dev-data:/app/data useme:dev
```

The image sets `NODE_ENV=production` and serves the web client and API on port 4100. Its Docker healthcheck calls the unauthenticated `/readyz` endpoint, which only reports ready when the database probe succeeds. `/healthz` is a liveness-only probe; `/api/health` remains as a readiness-compatible alias. Configure TLS at a trusted reverse proxy, set `COOKIE_SECURE=true`, provision admin and encryption secrets from a secret manager, and apply network restrictions before exposing any endpoint publicly. The current API still refuses public production startup while the PostgreSQL runtime adapter is incomplete; the Docker image is not a public production release.

## Public legal and IP setup

The public website now includes draft Terms, Privacy, Copyright/IP, Community and Safety pages. Fill the real entity/contact environment variables and set `LEGAL_REVIEW_APPROVED=true` only after Indian counsel has reviewed the exact release scope and policies. Production startup intentionally fails closed while any are missing. Registration requires acceptance of the current Terms, Privacy Notice and Community Guidelines versions, and those acceptances are stored in the append-only consent history. The copyright intake encrypts contact/evidence fields at rest and supports admin review; it does not automatically remove content, verify legal title, deliver statutory notices or run a formal uploader counter-notice process. See `docs/IP_OWNERSHIP_AND_COPYRIGHT.md` and `docs/COPYRIGHT_REGISTRATION_PREPARATION.md` for the software copyright and separate trademark clearance steps.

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
