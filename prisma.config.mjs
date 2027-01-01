// Prisma ORM 7 CLI configuration for the checked-in PostgreSQL contract.
// DATABASE_URL must point to PostgreSQL/PostGIS; the SQLite dev URL is not valid here.
export default {
  schema: "db/postgres/schema.prisma",
  datasource: {
    url: process.env.DATABASE_URL ?? ""
  }
};
