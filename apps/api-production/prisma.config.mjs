// This config is relative to apps/api-production when Prisma is invoked there.
export default {
  schema: "../../db/postgres/schema.prisma",
  datasource: {
    url: process.env.DATABASE_URL ?? ""
  }
};
