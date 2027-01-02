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

## Isolated PostgreSQL / Redis API profile

The root app (`npm run dev`, port 4100) remains the SQLite-backed local/development vertical slice. A separate NestJS runtime in `apps/api-production` uses Prisma 7, PostgreSQL/PostGIS and Redis. Its current implemented scope is authentication, account preferences, service catalogue, worker skills/availability, bookings and quotations. It is not yet a drop-in replacement for every root API module or every route consumed by the Expo app.

Create a private environment file, replace every sample secret with distinct URL-safe values from your secret manager, and use the *same* Postgres/Redis credentials in the corresponding connection URLs:

```bash
cp apps/api-production/.env.example apps/api-production/.env
# Edit apps/api-production/.env; never commit it.
docker compose --env-file apps/api-production/.env --profile production up -d --build
```

The API is exposed only on the Compose network at `api-production:4200`; it does not publish its own host port. Put a TLS-terminating ingress/reverse proxy on that network and route the API hostname to port 4200. The Postgres and Redis host bindings are loopback-only. Set a real HTTPS `CORS_ORIGINS` value and preserve `COOKIE_SECURE=true`; do not bypass these startup checks for public traffic.

The PostGIS image executes `db/postgres/migrations/*.sql` only when its data directory is first initialized. A later SQL file does not automatically upgrade an existing persistent volume. CI applies the complete ordered migration set to a clean database, including refresh-session and append-only security-event constraints. Production upgrades still require a controlled migration job with a tested backup/restore procedure and a release-specific migration record. Do not delete a live database volume to force init scripts to run again.

The native API routes match the existing Expo client's `/api/auth/native/register|login|refresh|logout` token shape; the client stores refresh tokens with Expo SecureStore and keeps access tokens in memory. The remainder of the Expo screen still consumes legacy marketplace/worker/account routes that are not yet fully mapped in the NestJS runtime, so do not switch a released mobile build to this base URL until route/response parity and device end-to-end tests pass.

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

1. Complete PostgreSQL/NestJS domain and route parity with the existing root API and Expo app; implement a controlled migration job and verified restore process for persistent environments.
2. Add Redis-backed session throttling, job queues, socket presence and notification delivery.
3. Configure secrets, TLS, domain/origin allow-lists, HSTS, backups, point-in-time recovery and restore verification.
4. Complete SAST/SCA, dependency SBOM, DAST, ASVS/API authorization and independent penetration tests.
5. Configure payment, map, identity, messaging and AI credentials with least privilege and spend limits; run sandbox tests and failure drills.
6. Complete India legal/compliance review and each service-category licensing/insurance/consumer-protection review before activating that service.
7. Run performance, accessibility, mobile device, low-connectivity and disaster-recovery tests.
8. Build and sign Android/iOS binaries and perform store policy reviews. Microsoft Store packaging/signing is separate work.

Never enable fuel logistics, regulated professional work, healthcare, matchmaking or financial settlement workflows solely because a category is present in the catalog. Each division needs local legal, provider and safety gates.
