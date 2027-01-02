# Prisma and PostgreSQL migration status

## Toolchain

- Prisma ORM / CLI: 7.10.1, maintained release line.
- PostgreSQL database contract: PostgreSQL 16 + PostGIS.
- Schema: `db/postgres/schema.prisma`.
- CLI config: `prisma.config.mjs`.
- Client generator: `prisma-client`, output to `db/postgres/generated/client` (generated output is not committed).
- SQL migrations remain the authoritative deployment sequence in `db/postgres/migrations/*.sql`.

Prisma 6 is no longer supported by Prisma. Prisma 8 is current, but it changes the schema/contract and CLI workflow. Prisma 7 remains maintained through 22 June 2028 and provides a compatible migration path for the existing `schema.prisma` contract. Review Prisma's current [release status](https://www.prisma.io/docs/orm/release-status) and [Prisma 7 upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7) before future major upgrades.

## Local commands

Set `DATABASE_URL` to a PostgreSQL/PostGIS connection string first. The repository's regular `.env.example` defaults to SQLite for local development, so it is not a valid Prisma datasource URL.

```sh
DATABASE_URL='postgresql://user:password@localhost:5432/useme?schema=public' npx prisma@7.10.1 validate --config=prisma.config.mjs
DATABASE_URL='postgresql://user:password@localhost:5432/useme?schema=public' npx prisma@7.10.1 generate --config=prisma.config.mjs
```

CI installs the exact CLI/client versions, applies every SQL migration to a fresh PostGIS database, validates the schema, and generates the client. Main CI #832 passed the migration/schema checks.

## Separate PostgreSQL runtime slice

Draft PR [#21](https://github.com/ImGh0st/USEME/pull/21) adds `apps/api-production/`, a separate NestJS runtime using Prisma 7, PostgreSQL/PostGIS and Redis. Its PR CI [#825](https://github.com/ImGh0st/USEME/actions/runs/53315903093) and push CI [#824](https://github.com/ImGh0st/USEME/actions/runs/53315901324) passed the PostgreSQL API Docker build and live HTTP smoke suite for the modules migrated in that branch. These checks validate a separate runtime slice, not full application cutover.

## What this does not mean

The root `apps/api/server.mjs` and existing web application still use synchronous SQLite statements. The `apps/api-production/` runtime is not yet a complete replacement for every legacy domain or connected to all existing web/mobile/admin clients. A safe cutover requires full domain/API parity, client migration, async repository/service parity, data migration and rollback drills, authorization/privacy/concurrency tests, production backups/restore, monitoring, secrets, and deployment verification. Do not route public traffic or remove the SQLite compatibility path until those gates pass.
