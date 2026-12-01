import { describe, expect, test } from "bun:test";
import { Prisma } from "@prisma/client";
import {
  explodeLegacyCoursesValue,
  mergeCourseItemOperations,
  PostgresCourseItemsStore,
  translateLegacyCourseWrite,
  type CourseItemStateRow,
} from "./courseItemsStore";

const item = (
  semester: string,
  courseId: string,
  position: number,
  rev: number,
  deletedAt: number | null = null,
  modifiedAt = deletedAt ?? 100,
): CourseItemStateRow => ({
  semester,
  courseId,
  position,
  rev: BigInt(rev),
  deletedAt: deletedAt === null ? null : new Date(deletedAt),
  modifiedAt,
});

describe("course item server merge rules", () => {
  test("a stale removal cannot erase an item changed after its base revision", () => {
    const merged = mergeCourseItemOperations({
      rows: [item("11410", "newer-add", 0, 8)],
      baseRev: 7,
      firstRev: 8,
      operations: [
        { type: "delete", semester: "11410", courseId: "newer-add" },
      ],
      now: 200,
    });

    expect(merged.changedRows).toEqual([]);
    expect(merged.rows[0]?.deletedAt).toBeNull();
  });

  test("a stale add cannot resurrect a newer tombstone", () => {
    const merged = mergeCourseItemOperations({
      rows: [item("11410", "removed", 0, 8, 180)],
      baseRev: 7,
      firstRev: 8,
      operations: [
        { type: "put", semester: "11410", courseId: "removed", position: 0 },
      ],
      now: 200,
    });

    expect(merged.changedRows).toEqual([]);
    expect(merged.rows[0]?.deletedAt?.getTime()).toBe(180);
  });

  test("a later server-order add can intentionally restore a tombstoned item", () => {
    const merged = mergeCourseItemOperations({
      rows: [item("11410", "restored", 0, 8, 180)],
      baseRev: 8,
      firstRev: 8,
      operations: [
        { type: "put", semester: "11410", courseId: "restored", position: 0 },
      ],
      now: 200,
    });

    expect(merged.rows[0]?.deletedAt).toBeNull();
    expect(merged.rows[0]?.rev).toBe(9n);
  });

  test("concurrent changes to different items keep both the add and removal", () => {
    const merged = mergeCourseItemOperations({
      rows: [
        item("11410", "kept", 0, 2),
        item("11410", "concurrent-add", 1, 3),
      ],
      baseRev: 2,
      firstRev: 3,
      operations: [
        { type: "delete", semester: "11410", courseId: "kept" },
        { type: "put", semester: "11410", courseId: "local-add", position: 1 },
      ],
      now: 200,
    });

    expect(
      merged.rows.map((row) => [row.courseId, Boolean(row.deletedAt)]),
    ).toEqual([
      ["kept", true],
      ["concurrent-add", false],
      ["local-add", false],
    ]);
    expect(merged.lastRev).toBe(5);
  });

  test("reorder changes are stored as item positions", () => {
    const merged = mergeCourseItemOperations({
      rows: [item("11410", "first", 0, 1), item("11410", "second", 1, 2)],
      baseRev: 2,
      firstRev: 2,
      operations: [
        { type: "put", semester: "11410", courseId: "second", position: 0 },
        { type: "put", semester: "11410", courseId: "first", position: 1 },
      ],
      now: 200,
    });

    expect(
      merged.rows
        .filter((row) => !row.deletedAt)
        .sort((left, right) => left.position - right.position)
        .map((row) => row.courseId),
    ).toEqual(["second", "first"]);
  });
});

describe("legacy course blob upgrade and translation", () => {
  test("explodes the previous semester map into ordered rows with server revisions", () => {
    const result = explodeLegacyCoursesValue(
      {
        "11410": ["CS101", "CS102", "CS103"],
        "11310": ["HIST"],
      },
      4,
      123,
    );

    expect(result.lastRev).toBe(8);
    expect(
      result.items
        .map(({ semester, courseId, position, rev }) => [
          semester,
          courseId,
          position,
          Number(rev),
        ])
        .sort((left, right) => String(left[0]).localeCompare(String(right[0]))),
    ).toEqual([
      ["11310", "HIST", 0, 5],
      ["11410", "CS101", 0, 6],
      ["11410", "CS102", 1, 7],
      ["11410", "CS103", 2, 8],
    ]);
  });

  test("legacy writes cannot resurrect a tombstone newer than the write", () => {
    const result = translateLegacyCourseWrite({
      rows: [item("11410", "deleted-after-read", 0, 4, 200)],
      value: { "11410": ["deleted-after-read"] },
      updatedAt: 150,
      lastModified: 140,
      firstRev: 4,
      now: 300,
    });

    expect(result.changedRows).toEqual([]);
    expect(result.value).toEqual({});
  });

  test("a newer legacy write changes membership and order per item", () => {
    const result = translateLegacyCourseWrite({
      rows: [item("11410", "old", 0, 1)],
      value: { "11410": ["new", "old"] },
      updatedAt: 300,
      lastModified: 300,
      firstRev: 1,
      now: 301,
    });

    expect(result.value).toEqual({ "11410": ["new", "old"] });
    expect(
      result.changedRows.map((row) => [row.courseId, row.position]),
    ).toEqual([
      ["new", 0],
      ["old", 1],
    ]);
    expect(result.lastRev).toBe(3);
  });

  test("merge adds missing items without moving, deleting, or restoring a newer tombstone", () => {
    const result = translateLegacyCourseWrite({
      rows: [
        item("11410", "server-first", 0, 1, null, 999),
        item("11410", "server-second", 1, 2, null, 999),
        item("11410", "deleted-recently", 2, 3, 950, 950),
        item("11410", "deleted-earlier", 3, 4, 800, 800),
      ],
      value: {
        "11410": [
          "server-second",
          "local-new",
          "server-first",
          "deleted-recently",
          "deleted-earlier",
        ],
      },
      updatedAt: 900,
      lastModified: 900,
      merge: true,
      firstRev: 4,
      now: 1_000,
    });

    expect(result.value).toEqual({
      "11410": [
        "server-first",
        "server-second",
        "local-new",
        "deleted-earlier",
      ],
    });
    expect(
      result.changedRows.map((row) => [
        row.courseId,
        row.position,
        row.deletedAt?.getTime() ?? null,
      ]),
    ).toEqual([
      ["local-new", 2, null],
      ["deleted-earlier", 3, null],
    ]);
  });

  test("a slow legacy client can remove and reorder past newer item timestamps", () => {
    const result = translateLegacyCourseWrite({
      rows: [
        item("11410", "remove-a", 0, 1, null, 1_700_000_301_000),
        item("11410", "move-b", 1, 2, null, 1_700_000_301_000),
        item("11410", "remove-c", 2, 3, null, 1_700_000_301_000),
      ],
      value: { "11410": ["move-b"] },
      // Five minutes behind server modifiedAt, but this write passes the
      // separate legacy blob timestamp gate in the Postgres store.
      updatedAt: 1_700_000_001_000,
      lastModified: 1_700_000_001_000,
      firstRev: 3,
      now: 1_700_000_301_000,
    });

    expect(result.value).toEqual({ "11410": ["move-b"] });
    expect(
      result.changedRows.map((row) => [
        row.courseId,
        row.position,
        Boolean(row.deletedAt),
      ]),
    ).toEqual([
      ["move-b", 0, false],
      ["remove-a", 0, true],
      ["remove-c", 2, true],
    ]);
  });
});

type FakeState = {
  lastRev: bigint;
  legacyImported: boolean;
};

const createFakeDatabase = () => {
  const states = new Map<string, FakeState>();
  const items = new Map<string, CourseItemStateRow>();
  const storage = new Map<
    string,
    { value: unknown; updatedAt: number | null; lastModified: number }
  >();
  const sqlCalls: string[] = [];
  const itemKey = (userId: string, semester: string, courseId: string) =>
    `${userId}\u0000${semester}\u0000${courseId}`;

  const transaction = {
    $executeRaw: async (query: Prisma.Sql) => {
      sqlCalls.push(query.sql);
      const values = query.values;
      if (
        query.sql.includes("INSERT INTO") &&
        query.sql.includes("user_course_storage_state")
      ) {
        const userId = String(values[0]);
        if (!states.has(userId)) {
          states.set(userId, { lastRev: 0n, legacyImported: false });
        }
      } else if (
        query.sql.includes("UPDATE") &&
        query.sql.includes("user_course_storage_state")
      ) {
        states.set(String(values[2]), {
          lastRev: BigInt(values[0] as number),
          legacyImported: values[1] as boolean,
        });
      } else if (
        query.sql.includes("INSERT INTO") &&
        query.sql.includes("user_course_storage_items")
      ) {
        const row: CourseItemStateRow = {
          semester: String(values[1]),
          courseId: String(values[2]),
          position: Number(values[3]),
          rev: BigInt(values[4] as bigint | number),
          deletedAt: values[5] as Date | null,
          modifiedAt: Number(values[6]),
        };
        items.set(itemKey(String(values[0]), row.semester, row.courseId), row);
      } else if (
        query.sql.includes("INSERT INTO") &&
        query.sql.includes("user_storage")
      ) {
        storage.set(`${String(values[0])}\u0000courses`, {
          value: JSON.parse(String(values[1])),
          updatedAt: Number(values[2]),
          lastModified: Number(values[3]),
        });
      }
      return 1;
    },
    $queryRaw: async <T>(query: Prisma.Sql) => {
      sqlCalls.push(query.sql);
      const userId = String(query.values[0]);
      let rows: unknown[] = [];
      if (
        query.sql.includes("FROM") &&
        query.sql.includes("user_course_storage_state")
      ) {
        const state = states.get(userId);
        rows = state ? [state] : [];
      } else if (
        query.sql.includes("FROM") &&
        query.sql.includes("user_course_storage_items")
      ) {
        rows = [...items.entries()]
          .filter(([key]) => key.startsWith(`${userId}\u0000`))
          .map(([, row]) => row);
      } else if (
        query.sql.includes("FROM") &&
        query.sql.includes("user_storage")
      ) {
        const record = storage.get(`${userId}\u0000courses`);
        rows = record ? [record] : [];
      }
      return rows as T;
    },
  };

  return {
    states,
    items,
    storage,
    sqlCalls,
    db: {
      $transaction: <T>(callback: (tx: typeof transaction) => Promise<T>) =>
        callback(transaction),
    },
  };
};

describe("Postgres course item store", () => {
  test("imports the old blob once, preserves order, and writes a derived blob", async () => {
    const fake = createFakeDatabase();
    fake.storage.set("user-1\u0000courses", {
      value: { "11410": ["A", "B"], "11310": ["C"] },
      updatedAt: 10,
      lastModified: 10,
    });
    const store = new PostgresCourseItemsStore(fake.db as never, () => 500);

    const initial = await store.pull("user-1", 0);
    expect(initial.value).toEqual({ "11410": ["A", "B"], "11310": ["C"] });
    expect(initial.items.map((row) => row.rev)).toEqual([1, 2, 3]);
    expect(fake.states.get("user-1")).toEqual({
      lastRev: 3n,
      legacyImported: true,
    });

    fake.storage.set("user-1\u0000courses", {
      value: { "11410": ["A", "B", "not-imported-twice"] },
      updatedAt: 20,
      lastModified: 20,
    });
    const second = await store.pull("user-1", initial.rev);
    expect(second.items).toEqual([]);
    expect(second.value).toEqual(initial.value);
    expect(
      fake.sqlCalls.some((sql) =>
        /(?:FROM|INTO|UPDATE)\s+"[^"]+"\."/.test(sql),
      ),
    ).toBe(true);
  });

  test("writes the compatibility blob from rows after per-item changes", async () => {
    const fake = createFakeDatabase();
    fake.storage.set("user-1\u0000courses", {
      value: { "11410": ["A", "B"] },
      updatedAt: 10,
      lastModified: 10,
    });
    const store = new PostgresCourseItemsStore(fake.db as never, () => 500);
    await store.pull("user-1", 0);

    const result = await store.push("user-1", 2, [
      { type: "delete", semester: "11410", courseId: "A" },
      { type: "put", semester: "11410", courseId: "C", position: 1 },
    ]);

    expect(result.value).toEqual({ "11410": ["B", "C"] });
    expect(fake.storage.get("user-1\u0000courses")?.value).toEqual({
      "11410": ["B", "C"],
    });
    expect(fake.items.get("user-1\u000011410\u0000A")?.deletedAt).toEqual(
      new Date(500),
    );
  });

  test("legacy writes use the blob timestamp gate, then apply full desired state despite item clock skew", async () => {
    const blobUpdatedAt = 1_700_000_000_000;
    const serverNow = blobUpdatedAt + 5 * 60_000;
    const fake = createFakeDatabase();
    fake.states.set("user-1", { lastRev: 3n, legacyImported: true });
    fake.storage.set("user-1\u0000courses", {
      value: { "11410": ["A", "B", "C"] },
      updatedAt: blobUpdatedAt,
      lastModified: blobUpdatedAt,
    });
    fake.items.set(
      "user-1\u000011410\u0000A",
      item("11410", "A", 0, 1, null, serverNow),
    );
    fake.items.set(
      "user-1\u000011410\u0000B",
      item("11410", "B", 1, 2, null, serverNow),
    );
    fake.items.set(
      "user-1\u000011410\u0000C",
      item("11410", "C", 2, 3, null, serverNow),
    );
    const store = new PostgresCourseItemsStore(
      fake.db as never,
      () => serverNow,
    );

    const result = await store.applyLegacyWrite(
      "user-1",
      { "11410": ["B", "A"] },
      blobUpdatedAt + 1,
      blobUpdatedAt + 1,
      false,
    );

    expect(result.value).toEqual({ "11410": ["B", "A"] });
    expect(fake.items.get("user-1\u000011410\u0000B")?.position).toBe(0);
    expect(fake.items.get("user-1\u000011410\u0000A")?.position).toBe(1);
    expect(fake.items.get("user-1\u000011410\u0000C")?.deletedAt).toEqual(
      new Date(serverNow),
    );
    expect(fake.sqlCalls.some((sql) => sql.includes("GREATEST"))).toBe(true);
  });

  test("legacy non-merge writes at or behind the stored blob timestamp are ignored", async () => {
    const fake = createFakeDatabase();
    fake.states.set("user-1", { lastRev: 1n, legacyImported: true });
    fake.storage.set("user-1\u0000courses", {
      value: { "11410": ["A"] },
      updatedAt: 200,
      lastModified: 200,
    });
    fake.items.set("user-1\u000011410\u0000A", item("11410", "A", 0, 1));
    const store = new PostgresCourseItemsStore(fake.db as never, () => 300);

    const result = await store.applyLegacyWrite(
      "user-1",
      { "11410": ["B"] },
      200,
      200,
      false,
    );

    expect(result).toEqual({ value: { "11410": ["A"] }, changed: false });
    expect(fake.items.has("user-1\u000011410\u0000B")).toBe(false);
  });

  test("legacy merge unions into the server state even when its blob timestamp is newer", async () => {
    const fake = createFakeDatabase();
    fake.states.set("user-1", { lastRev: 2n, legacyImported: true });
    fake.storage.set("user-1\u0000courses", {
      value: { "11410": ["A"] },
      updatedAt: 500,
      lastModified: 500,
    });
    fake.items.set("user-1\u000011410\u0000A", item("11410", "A", 0, 1));
    fake.items.set("user-1\u000011410\u0000X", item("11410", "X", 1, 2, 600));
    const store = new PostgresCourseItemsStore(fake.db as never, () => 1_000);

    const result = await store.applyLegacyWrite(
      "user-1",
      { "11410": ["B", "A", "X"] },
      400,
      400,
      true,
    );

    expect(result.value).toEqual({ "11410": ["A", "B"] });
    expect(fake.items.get("user-1\u000011410\u0000A")?.position).toBe(0);
    expect(fake.items.get("user-1\u000011410\u0000B")?.position).toBe(1);
    expect(fake.items.get("user-1\u000011410\u0000X")?.deletedAt).toEqual(
      new Date(600),
    );
  });
});
