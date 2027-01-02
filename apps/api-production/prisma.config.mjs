// This config is relative to apps/api-production when Prisma is invoked there.
// Client generation and TypeScript builds must not depend on Prisma Compute runtime
// variables: Prisma Compute does not expose service variables during the build.
// The localhost URL is only a schema-generation placeholder. The API runtime has
// its own fail-closed DATABASE_URL validation in src/config/app-config.ts and
// PrismaService; it is never used as a production database connection.
const buildDatasourceUrl = "postgresql://build:build@127.0.0.1:5432/useme?schema=public";
const configuredDatasourceUrl = process.env.DATABASE_URL?.trim();

export default {
  schema: "../../db/postgres/schema.prisma",
  datasource: {
    url: configuredDatasourceUrl || buildDatasourceUrl
  }
};
