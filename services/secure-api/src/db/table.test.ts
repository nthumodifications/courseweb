import { describe, expect, test } from "bun:test";
import { createTableSql } from "./table";

describe("schema-qualified SQL table names", () => {
  test("uses the schema query parameter", () => {
    const table = createTableSql(
      "postgresql://user:pass@localhost:5432/db?schema=nthumods-auth",
    );

    expect(table("push_notifier_lease").sql).toBe(
      '"nthumods-auth"."push_notifier_lease"',
    );
  });

  test("defaults to public when the schema parameter is absent", () => {
    const table = createTableSql("postgresql://user:pass@localhost:5432/db");

    expect(table("User").sql).toBe('"public"."User"');
  });

  test("escapes quotes in schema and table identifiers", () => {
    const table = createTableSql(
      "postgresql://user:pass@localhost:5432/db?schema=odd%22schema",
    );

    expect(table('odd"table').sql).toBe('"odd""schema"."odd""table"');
  });
});
