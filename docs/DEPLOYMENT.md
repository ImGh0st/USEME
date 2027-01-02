# Deployment notes

## Local development (tested)

Node.js 22.9 or newer is sufficient; no third-party npm packages are needed for the local slice.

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

## PostgreSQL / Redis and separate production API

The root/local development API (`npm run dev`, port 4100) still uses the SQLite development adapter. A separate NestJS runtime exists at `apps/api-production`; it connects Prisma 7 to PostgreSQL/PostGIS and Redis. It currently implements the authentication/account/preferences, service catalogue, worker and booking vertical slice only. It is not a drop-in replacement for all legacy SQLite modules and does not yet have full feature parity.

For a clean database and an isolated production-profile API container:

```bash
export POSTGRES_PASSWORD='<strong-secret-from-secret-manager>'
export REDIS_PASSWORD='<different-strong-secret-from-secret-manager>'
export CORS_ORIGINS='https://app.your-domain.example'
docker compose --profile production up -d --build
```

The `api-production` service listens on container port 4200 and is exposed only to the Compose network; terminate TLS at a trusted ingress/reverse proxy and route the API hostname to that service. It requires PostgreSQL and Redis health checks, secure cookies, HTTPS CORS origins and policy acceptance. Do not expose PostgreSQL/Redis ports publicly.

The PostGIS image processes `db/postgres/migrations/*.sql` through `/docker-entrypoint-initdb.d` **only when its data directory is first initialized**. Adding a later SQL file does not update an already-initialized persistent volume. CI applies all migrations to a clean database, but production upgrades still require a controlled, one-time migration job with backups, ordering, checksum/release tracking and rollback/restore procedure. Do not delete a live database volume to force scripts to run again.

The native auth flow in this runtime uses short-lived access tokens and rotating, hashed refresh-token families. It is not yet consumed by the Expo shell; secure Keychain/Keystore storage and client-side single-flight refresh still need to be implemented and tested.

## Container image

```bash
docker build -t useme:dev .
```

The image serves the web client and API on port 4100. Configure TLS at a trusted reverse proxy, set `COOKIE_SECURE=true`, configure a persistent volume for `/app/data`, provision admin secrets from a secret manager, and apply network restrictions before exposing any endpoint publicly.

## Public legal and IP setup

The public website now includes draft Terms, Privacy, Copyright/IP, Community and Safety pages. Fill the real entity/contact environment variables and set `LEGAL_REVIEW_APPROVED=true` only after Indian counsel has reviewed the exact release scope and policies. Production startup intentionally fails closed while any are missing. Registration requires acceptance of the current Terms, Privacy Notice and Community Guidelines versions, and those acceptances are stored in the append-only consent history. The copyright intake encrypts contact/evidence fields at rest and supports admin review; it does not automatically remove content, verify legal title, deliver statutory notices or run a formal uploader counter-notice process. See `docs/IP_OWNERSHIP_AND_COPYRIGHT.md` and `docs/COPYRIGHT_REGISTRATION_PREPARATION.md` for the software copyright and separate trademark clearance steps.

## Required production release gates

1. Complete PostgreSQL runtime parity across the existing USEME domains; implement a controlled migration runner and release/restore process for persistent environments.
2. Add Redis-backed session throttling, job queues, socket presence and notification delivery.
3. Configure secrets, TLS, domain/origin allow-lists, HSTS, backups, point-in-time recovery and restore verification.
4. Complete SAST/SCA, dependency SBOM, DAST, ASVS/API authorization and independent penetration tests.
5. Configure payment, map, identity, messaging and AI credentials with least privilege and spend limits; run sandbox tests and failure drills.
6. Complete India legal/compliance review and each service-category licensing/insurance/consumer-protection review before activating that service.
7. Run performance, accessibility, mobile device, low-connectivity and disaster-recovery tests.
8. Build and sign Android/iOS binaries and perform store policy reviews. Microsoft Store packaging/signing is separate work.

Never enable fuel logistics, regulated professional work, healthcare, matchmaking or financial settlement workflows solely because a category is present in the catalog. Each division needs local legal, provider and safety gates.
