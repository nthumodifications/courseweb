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

  test("old snapshots cannot resurrect a tombstone or erase a newer add", () => {
    const result = translateLegacyCourseWrite({
      rows: [
        item("11410", "deleted-after-read", 0, 4, 200),
        item("11410", "added-after-read", 1, 5, null, 250),
      ],
      value: { "11410": ["deleted-after-read"] },
      updatedAt: 150,
      lastModified: 140,
      firstRev: 5,
      now: 300,
    });

    expect(result.changedRows).toEqual([]);
    expect(result.value).toEqual({ "11410": ["added-after-read"] });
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
});
