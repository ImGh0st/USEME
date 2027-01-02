# Prisma Compute deployment status and troubleshooting

## Current root-service blocker

The repository root is **not currently a valid production deployment target** for Prisma Compute. A root-level deployment uses the root package.json: its start command launches apps/api/server.mjs, and that server creates the legacy synchronous SQLite database adapter. apps/api/src/config.mjs deliberately rejects a PostgreSQL DATABASE_URL because that adapter does not use PostgreSQL. With no database URL, production mode also refuses the SQLite development database. The root package currently has no build script.

This is a fail-closed safety boundary, not a reason to remove the guard or point production at an ephemeral SQLite file. Until the existing feature set has PostgreSQL runtime parity, do not change the root start command to a partial replacement API.

A browser page that says only "upstream error" cannot distinguish a failed build from a process that exits during startup or fails to listen. The exact reason must be read from the deployment's build or runtime log.

## PostgreSQL migration service

apps/api-production/ is a separate NestJS + Prisma 7 + PostgreSQL/PostGIS + Redis API. Its checked-in CI workflow applies the SQL migrations and catalogue seed to clean PostgreSQL, generates Prisma Client, builds/tests the API, starts it against PostgreSQL and Redis, and exercises live HTTP workflows.

This is a tested intermediate backend, **not feature parity with the existing USEME application**. Its wired HTTP modules cover account/session, preferences, catalogue and gated-service interest, worker profiles, booking/quotation flows, customer-owned universal needs/middlemanship cases, business workspace, a role-protected admin control API, bounded AI assistance and platform-operations workflows for partner applications, private-vault verification requests, encrypted support/safety cases, consent history and privacy requests/core export. Worker assignment response is limited to the assigned provider; customer location is hidden until that provider accepts. Provider assignment, case-state transitions and audit inspection require the `admin` role. Administrator capability is not granted by public registration; provision it only through the audited operator command described below. The new platform-operations routes do not imply external identity verification, a private evidence vault, emergency-services dispatch, staffed support, automated account erasure or insurer/TPA integration; these remain blocked or manual. It still does not replace attachments/media scanning, private calling, travel, passenger/freight pooling, worker protection claims, revenue/settlements, content-rights operations, or the complete web/mobile delivery layer. Do not switch the public root service to it until the missing modules and web integration have regression coverage.

## Build-time and runtime database settings

Prisma Compute supplies service variables at runtime, not while the app is built. Client generation must therefore be able to run without a production password. apps/api-production/prisma.config.mjs uses a loopback-only placeholder solely for Prisma schema/client generation when DATABASE_URL is absent; the API test job explicitly tests this build with DATABASE_URL empty. It is not a production connection string and is not used by the running API. The API Dockerfile now uses the committed lockfile and npm ci in both build and runtime stages.

At runtime, the production API fails closed unless the following are set:

- DATABASE_URL: a real PostgreSQL connection URL for the database with all db/postgres/migrations/*.sql migrations applied in order (including 016_one_middlemanship_case_per_need.sql) and db/postgres/seeds/001_service_catalog.sql seeded.
- REDIS_URL: a real redis:// or rediss:// endpoint. Redis is required by the distributed rate-limit guard; missing or disconnected Redis causes readiness/startup to fail closed.
- NODE_ENV=production, COOKIE_SECURE=true, CORS_ORIGINS with exact HTTPS origin(s) (not paths), and SESSION_DAYS from 1 through 90. REQUIRE_POLICY_ACCEPTANCE defaults to true in production and should remain enabled.
- TRUST_PROXY=true only when the service is behind the trusted platform proxy; otherwise leave it false.

Do not put production URLs, passwords, API keys, or other secrets in Git, the build command, or committed .env files. Set runtime values in the Prisma Compute service/variable-group settings. Use a separate non-production database and Redis namespace for previews.

## Administrator provisioning and middlemanship controls

Public registration supports customer, worker and business roles only. It cannot create an administrator. A trusted platform operator must verify the person's identity, approval and least-privilege need before granting that capability. The API includes an idempotent operator-only command that grants the admin role to an existing active account and appends an immutable audit event:

~~~bash
cd apps/api-production
USEME_ADMIN_EMAIL="approved-admin@example.com" \
CONFIRM_ADMIN_EMAIL="approved-admin@example.com" \
DATABASE_URL="postgresql://..." \
npm run admin:grant
~~~

Use a secret manager or protected operator environment for DATABASE_URL; do not put it in shell history or a committed file. The command refuses mismatched confirmation, unknown accounts and inactive accounts. Do not expose a public admin-role assignment endpoint.

~~~
POST /api/needs
GET  /api/needs
GET  /api/needs/:id
POST /api/needs/:id/cases
GET  /api/middlemanship/cases
GET  /api/middlemanship/cases/:caseId
POST /api/middlemanship/cases/:caseId/assignments       (admin)
PATCH /api/middlemanship/assignments/:id/respond        (assigned worker)
PATCH /api/middlemanship/cases/:caseId/status           (admin)
GET  /api/middlemanship/cases/:caseId/audit              (admin)
~~~

Customer queries are owner-scoped. A provider cannot see a case before an assignment exists, and cannot see its customer location until accepting the assignment. The admin case list is the matching queue; customer and worker lists remain limited to their own/assigned cases. A database unique index enforces one case per need and repeated case-creation requests return the existing case. The live smoke test verifies these boundaries, the authorized assignment workflow, accepted-provider location release, staff-only transitions and append-only audit access.

## Local verification of the PostgreSQL migration service

From the repository root:

~~~bash
cd apps/api-production
npm ci
npm run build
npm test
~~~

For a live service test, use a disposable PostGIS database and Redis instance, apply the complete migration set and seed, then start with the required runtime variables. The CI job is the current verified example of this flow. The API does not run schema migrations on ordinary application startup.

## Prisma Compute log triage

1. In the Prisma Console, open the build for the affected branch and inspect the first failing build step. Native Prisma Builds logs are shown in the Console.
2. Check the service's runtime logs for startup exceptions, missing DATABASE_URL/REDIS_URL, failed database connections, and bind/port errors.
3. Confirm the server reads PORT and binds to 0.0.0.0.
4. Confirm readiness, not just process liveness: the PostgreSQL API's /api/health/ready checks PostgreSQL and Redis.

The Prisma CLI commands below help when the project is linked:

~~~bash
npx prisma build list --limit 20
npx prisma service logs <service-name> --tail 200
~~~

npx prisma build logs only reads builds that ran through GitHub Actions; native Prisma Builds logs are in the Console. A healthy GitHub Actions run proves the tested branch/commit passed that workflow. It does not prove that a different root service configuration or its live secrets are correct.

## Release boundary

Do not mark the project production-ready based only on Prisma schema validation, CI, or this intermediate migration service. The whole existing API needs PostgreSQL repository parity; web/admin parity, payment/map/identity/provider integrations, backups and restore drills, performance/accessibility/device QA, legal and licensing approvals, and independent security testing remain separate release gates. See docs/IMPLEMENTATION_MATRIX.md and docs/DEPLOYMENT.md.
