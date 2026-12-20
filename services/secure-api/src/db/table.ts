import { Prisma } from "@prisma/client";

const quoteIdentifier = (identifier: string) =>
  `"${identifier.replaceAll('"', '""')}"`;

const schemaFromDatabaseUrl = (databaseUrl?: string) => {
  if (!databaseUrl) return "public";
  try {
    return new URL(databaseUrl).searchParams.get("schema") || "public";
  } catch {
    return "public";
  }
};

/** Create schema-qualified SQL table fragments using the configured database schema. */
export const createTableSql = (databaseUrl = process.env["DATABASE_URL"]) => {
  const schema = schemaFromDatabaseUrl(databaseUrl);
  return (table: string): Prisma.Sql =>
    Prisma.raw(`${quoteIdentifier(schema)}.${quoteIdentifier(table)}`);
};

// Resolve the schema once at module load so raw SQL never depends on search_path.
export const tableSql = createTableSql();
