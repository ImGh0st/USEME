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

CI installs the exact CLI/client versions, applies every SQL migration to a fresh PostGIS database, validates the schema, and generates the client.

## What this does not mean

The generated Prisma client is not yet used by the running API. Existing service modules use synchronous SQLite statements; Prisma/PostgreSQL operations are asynchronous. A safe migration requires async repositories, transactional service ports, authorization and data-privacy parity tests, database-backed integration tests, concurrent-request/load validation, backup/restore verification, and a controlled deployment/data migration plan. Do not change `DATABASE_URL` in a production environment until this work is finished.
