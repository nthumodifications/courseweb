import { describe, expect, test } from "bun:test";
import { Prisma } from "@prisma/client";
import {
  ITEM_SYNC_KEYS,
  PostgresKeyedItemStore,
  PostgresCourseItemsStore,
  explodeLegacyCoursesValue,
  mergeCourseItemOperations,
  mergeKeyedItemOperations,
  normalizeStorageItems,
  translateLegacyCourseWrite,
  translateLegacyItemWrite,
  type CourseItemStateRow,
  type ItemSyncKey,
} from "./courseItemsStore";

const tuple = (group: string, id: string) => JSON.stringify([group, id]);
const row = (
  itemId: string,
  value: unknown,
  position: number | null,
  rev: number,
  deletedAt: number | null = null,
  modifiedAt = deletedAt ?? 100,
) => ({
  itemId,
  value,
  position,
  rev: BigInt(rev),
  deletedAt: deletedAt === null ? null : new Date(deletedAt),
  modifiedAt,
});
const favRow = (id: string, rev: number, deletedAt: number | null = null) =>
  row(id, id, rev - 1, rev, deletedAt);
const courseRow = (
  semester: string,
  courseId: string,
  rev: number,
  deletedAt: number | null = null,
) =>
  row(
    tuple(semester, courseId),
    { semester, courseId },
    rev - 1,
    rev,
    deletedAt,
  );
const customItem = (id: string, title: string) => ({
  id,
  title,
  color: "#123456",
  slots: [{ day: 0, start: "09:00", end: "10:00" }],
});

describe("shared keyed item merge rules", () => {
  test.each(ITEM_SYNC_KEYS)(
    "stale %s writes cannot erase or resurrect a newer item",
    (key) => {
      const existing =
        key === "courses"
          ? courseRow("11410", "CS101", 8, 180)
          : key === "course_favourites"
            ? favRow("CS101", 8, 180)
            : row(
                tuple("11410", "item-1"),
                customItem("item-1", "Old"),
                0,
                8,
                180,
              );
      const rejectedValue =
        key === "courses"
          ? { semester: "11410", courseId: "CS101" }
          : key === "course_favourites"
            ? "CS101"
            : customItem("item-1", "Restored");
      const merged = mergeKeyedItemOperations({
        rows: [existing],
        baseRev: 7,
        firstRev: 8,
        operations: [
          {
            type: "put",
            itemId: existing.itemId,
            value: rejectedValue,
            position: 0,
          },
        ],
        now: 200,
      });
      expect(merged.changedRows).toEqual([]);
      expect(merged.rows[0]?.deletedAt?.getTime()).toBe(180);

      const staleDelete = mergeKeyedItemOperations({
        rows: [{ ...existing, deletedAt: null }],
        baseRev: 7,
        firstRev: 8,
        operations: [{ type: "delete", itemId: existing.itemId }],
        now: 200,
      });
      expect(staleDelete.changedRows).toEqual([]);
      expect(staleDelete.rows[0]?.deletedAt).toBeNull();
    },
  );

  test.each([
    ["courses", { "11410": ["A"] }, ["11410", "A"]] as const,
    ["course_favourites", ["A"], "A"] as const,
    [
      "timetable_custom_items",
      { "11410": [customItem("A", "old")] },
      ["11410", "A"],
    ] as const,
  ])(
    "legacy merge only adds for %s and never edits or removes",
    (key, value, identity) => {
      const existing =
        key === "courses"
          ? courseRow("11410", "A", 1)
          : key === "course_favourites"
            ? favRow("A", 1)
            : row(tuple("11410", "A"), customItem("A", "server edit"), 0, 1);
      const localValue =
        key === "courses"
          ? { "11410": ["A", "B"] }
          : key === "course_favourites"
            ? ["A", "B"]
            : {
                "11410": [
                  customItem("A", "local edit"),
                  customItem("B", "new"),
                ],
              };
      const result = translateLegacyItemWrite({
        key,
        rows: [existing],
        value: localValue,
        updatedAt: 900,
        lastModified: 900,
        merge: true,
        firstRev: 1,
        now: 1_000,
      });
      expect(result.changedRows).toHaveLength(1);
      expect(result.value).toEqual(
        key === "courses"
          ? { "11410": ["A", "B"] }
          : key === "course_favourites"
            ? ["A", "B"]
            : {
                "11410": [
                  customItem("A", "server edit"),
                  customItem("B", "new"),
                ],
              },
      );
      expect(
        result.rows.find(
          (item) =>
            item.itemId ===
            (typeof identity === "string"
              ? identity
              : tuple(identity[0], identity[1])),
        )?.value,
      ).toEqual(
        key === "courses"
          ? { semester: "11410", courseId: "A" }
          : key === "course_favourites"
            ? "A"
            : customItem("A", "server edit"),
      );
    },
  );

  test.each(ITEM_SYNC_KEYS)(
    "slow-clock legacy %s clients can still remove live items",
    (key) => {
      const existing =
        key === "courses"
          ? courseRow("11410", "remove", 1)
          : key === "course_favourites"
            ? favRow("remove", 1)
            : row(
                tuple("11410", "remove"),
                customItem("remove", "Remove"),
                0,
                1,
              );
      existing.modifiedAt = 1_700_000_301_000;
      const result = translateLegacyItemWrite({
        key,
        rows: [existing],
        value: key === "courses" ? {} : key === "course_favourites" ? [] : {},
        updatedAt: 1_700_000_001_000,
        lastModified: 1_700_000_001_000,
        firstRev: 1,
        now: 1_700_000_301_000,
      });
      expect(result.changedRows).toHaveLength(1);
      expect(result.changedRows[0]?.deletedAt?.getTime()).toBe(
        1_700_000_301_000,
      );
    },
  );

  test("courses compatibility helpers retain step-1 revisions and ordered value", () => {
    const exploded = explodeLegacyCoursesValue({ "11410": ["A", "B"] }, 4, 123);
    expect(exploded.lastRev).toBe(6);
    expect(
      exploded.items.map(({ courseId, position, rev }) => [
        courseId,
        position,
        Number(rev),
      ]),
    ).toEqual([
      ["A", 0, 5],
      ["B", 1, 6],
    ]);
    const merged = mergeCourseItemOperations({
      rows: exploded.items,
      baseRev: 6,
      firstRev: 6,
      operations: [
        { type: "put", semester: "11410", courseId: "B", position: 0 },
      ],
      now: 200,
    });
    expect(merged.rows.map((item) => [item.courseId, item.position])).toEqual([
      ["A", 0],
      ["B", 0],
    ]);
  });

  test("normalizes the three legacy shapes into per-item JSON values", () => {
    expect(
      normalizeStorageItems("courses", { "11410": ["A"] })[0],
    ).toMatchObject({
      itemId: tuple("11410", "A"),
      value: { semester: "11410", courseId: "A" },
      position: 0,
    });
    expect(normalizeStorageItems("course_favourites", ["A"])[0]).toMatchObject({
      itemId: "A",
      value: "A",
      position: 0,
    });
    expect(
      normalizeStorageItems("timetable_custom_items", {
        "11410": [customItem("A", "A")],
      })[0],
    ).toMatchObject({
      itemId: tuple("11410", "A"),
      value: customItem("A", "A"),
      position: 0,
    });
  });
});

type FakeState = { lastRev: bigint; legacyImported: boolean };
type FakeRow = {
  itemId: string;
  value: unknown;
  position: number | null;
  rev: bigint;
  deletedAt: Date | null;
  modifiedAt: number;
};
type FakeBlob = {
  value: unknown;
  updatedAt: number | null;
  lastModified: number;
};
const composite = (...parts: string[]) => parts.join("\u0000");

const createFakeDatabase = () => {
  const states = new Map<string, FakeState>();
  const items = new Map<string, FakeRow>();
  const storage = new Map<string, FakeBlob>();
  const sqlCalls: string[] = [];
  const transaction = {
    $executeRaw: async (query: Prisma.Sql) => {
      sqlCalls.push(query.sql);
      const values = query.values;
      if (
        query.sql.includes("INSERT INTO") &&
        query.sql.includes("user_storage_item_state")
      ) {
        const id = composite(String(values[0]), String(values[1]));
        if (!states.has(id))
          states.set(id, { lastRev: 0n, legacyImported: false });
      } else if (
        query.sql.includes("UPDATE") &&
        query.sql.includes("user_storage_item_state")
      ) {
        states.set(composite(String(values[2]), String(values[3])), {
          lastRev: BigInt(values[0] as number),
          legacyImported: values[1] as boolean,
        });
      } else if (
        query.sql.includes("INSERT INTO") &&
        query.sql.includes("user_storage_items")
      ) {
        const row: FakeRow = {
          itemId: String(values[2]),
          value: JSON.parse(String(values[3])),
          position: values[4] === null ? null : Number(values[4]),
          rev: BigInt(values[5] as bigint | number),
          deletedAt: values[6] as Date | null,
          modifiedAt: Number(values[7]),
        };
        items.set(
          composite(String(values[0]), String(values[1]), row.itemId),
          row,
        );
      } else if (
        query.sql.includes("INSERT INTO") &&
        query.sql.includes("user_storage")
      ) {
        const id = composite(String(values[0]), String(values[1]));
        const previous = storage.get(id);
        storage.set(id, {
          value: JSON.parse(String(values[2])),
          updatedAt: Math.max(
            (previous?.updatedAt ?? -1) + 1,
            Number(values[3]),
          ),
          lastModified: Math.max(
            previous?.lastModified ?? -1,
            Number(values[4]),
          ),
        });
      }
      return 1;
    },
    $queryRaw: async <T>(query: Prisma.Sql) => {
      sqlCalls.push(query.sql);
      const userId = String(query.values[0]);
      const key = String(query.values[1]);
      let rows: unknown[] = [];
      if (
        query.sql.includes("FROM") &&
        query.sql.includes("user_storage_item_state")
      ) {
        const state = states.get(composite(userId, key));
        rows = state ? [state] : [];
      } else if (
        query.sql.includes("FROM") &&
        query.sql.includes("user_storage_items")
      ) {
        rows = [...items.entries()]
          .filter(([id]) => id.startsWith(composite(userId, key) + "\u0000"))
          .map(([, value]) => value);
      } else if (
        query.sql.includes("FROM") &&
        query.sql.includes("user_storage")
      ) {
        const blob = storage.get(composite(userId, key));
        rows = blob ? [blob] : [];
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

describe("Postgres keyed item store", () => {
  test("imports each legacy blob once into independent key revisions", async () => {
    const fake = createFakeDatabase();
    fake.storage.set(composite("user-1", "courses"), {
      value: { "11410": ["A", "B"] },
      updatedAt: 10,
      lastModified: 10,
    });
    fake.storage.set(composite("user-1", "course_favourites"), {
      value: ["CS101", "CS102"],
      updatedAt: 11,
      lastModified: 11,
    });
    fake.storage.set(composite("user-1", "timetable_custom_items"), {
      value: { "11410": [customItem("custom", "Custom")] },
      updatedAt: 12,
      lastModified: 12,
    });
    const store = new PostgresKeyedItemStore(fake.db as never, () => 500);
    const [courses, favourites, custom] = await Promise.all(
      ITEM_SYNC_KEYS.map((key) => store.pull("user-1", key, 0)),
    );
    expect(courses?.value).toEqual({ "11410": ["A", "B"] });
    expect(favourites?.value).toEqual(["CS101", "CS102"]);
    expect(custom?.value).toEqual({
      "11410": [customItem("custom", "Custom")],
    });
    expect(courses?.items.map((item) => item.rev)).toEqual([1, 2]);
    expect(favourites?.items.map((item) => item.rev)).toEqual([1, 2]);
    expect(fake.states.get(composite("user-1", "courses"))?.lastRev).toBe(2n);
    expect(
      fake.states.get(composite("user-1", "course_favourites"))?.lastRev,
    ).toBe(2n);

    fake.storage.set(composite("user-1", "course_favourites"), {
      value: ["CS101", "CS102", "not-imported-again"],
      updatedAt: 100,
      lastModified: 100,
    });
    const secondPull = await store.pull("user-1", "course_favourites", 2);
    expect(secondPull.items).toEqual([]);
    expect(secondPull.value).toEqual(["CS101", "CS102"]);
  });

  test.each(ITEM_SYNC_KEYS)(
    "writes a derived %s blob with monotonic updatedAt",
    async (key) => {
      const fake = createFakeDatabase();
      fake.storage.set(composite("user-1", key), {
        value:
          key === "courses"
            ? { "11410": ["A"] }
            : key === "course_favourites"
              ? ["A"]
              : { "11410": [customItem("A", "A")] },
        updatedAt: 100,
        lastModified: 100,
      });
      const store = new PostgresKeyedItemStore(fake.db as never, () => 50);
      await store.pull("user-1", key, 0);
      const newItem =
        key === "courses"
          ? {
              itemId: tuple("11410", "B"),
              value: { semester: "11410", courseId: "B" },
              position: 1,
            }
          : key === "course_favourites"
            ? { itemId: "B", value: "B", position: 1 }
            : {
                itemId: tuple("11410", "B"),
                value: customItem("B", "B"),
                position: 1,
              };
      const result = await store.push("user-1", key, 1, [
        { type: "put", ...newItem },
      ]);
      expect(result.changed).toBe(true);
      expect(
        fake.storage.get(composite("user-1", key))?.updatedAt,
      ).toBeGreaterThan(100);
      expect(fake.storage.get(composite("user-1", key))?.value).toEqual(
        result.value,
      );
      expect(fake.sqlCalls.some((sql) => sql.includes("GREATEST"))).toBe(true);
      expect(
        fake.sqlCalls.some((sql) =>
          /(?:FROM|INTO|UPDATE)\s+"[^"]+"\./.test(sql),
        ),
      ).toBe(true);
    },
  );

  test("legacy blob timestamp gate runs before non-merge LWW translation", async () => {
    const fake = createFakeDatabase();
    fake.storage.set(composite("user-1", "course_favourites"), {
      value: ["A"],
      updatedAt: 200,
      lastModified: 200,
    });
    const store = new PostgresKeyedItemStore(fake.db as never, () => 300);
    const rejected = await store.applyLegacyWrite(
      "user-1",
      "course_favourites",
      ["B"],
      200,
      200,
      false,
    );
    expect(rejected).toEqual({ value: ["A"], changed: true });
    expect(
      fake.storage.get(composite("user-1", "course_favourites"))?.value,
    ).toEqual(["A"]);

    const accepted = await store.applyLegacyWrite(
      "user-1",
      "course_favourites",
      ["B"],
      201,
      201,
      false,
    );
    expect(accepted.value).toEqual(["B"]);
    expect(
      fake.storage.get(composite("user-1", "course_favourites"))?.value,
    ).toEqual(["B"]);
  });

  test("course adapter preserves the original courses route/store behavior", async () => {
    const fake = createFakeDatabase();
    fake.storage.set(composite("user-1", "courses"), {
      value: { "11410": ["A", "B"] },
      updatedAt: 10,
      lastModified: 10,
    });
    const store = new PostgresCourseItemsStore(fake.db as never, () => 500);
    const initial = await store.pull("user-1", 0);
    expect(initial.value).toEqual({ "11410": ["A", "B"] });
    const update = await store.push("user-1", initial.rev, [
      { type: "delete", semester: "11410", courseId: "A" },
      { type: "put", semester: "11410", courseId: "C", position: 1 },
    ]);
    expect(update.value).toEqual({ "11410": ["B", "C"] });
    expect(fake.storage.get(composite("user-1", "courses"))?.value).toEqual(
      update.value,
    );
  });

  test("legacy course adapter retains the stale blob gate and clock-skew removal behavior", async () => {
    const fake = createFakeDatabase();
    fake.storage.set(composite("user-1", "courses"), {
      value: { "11410": ["A", "B", "C"] },
      updatedAt: 1_700_000_000_000,
      lastModified: 1_700_000_000_000,
    });
    const store = new PostgresCourseItemsStore(
      fake.db as never,
      () => 1_700_000_301_000,
    );
    const result = await store.applyLegacyWrite(
      "user-1",
      { "11410": ["B", "A"] },
      1_700_000_000_001,
      1_700_000_000_001,
      false,
    );
    expect(result.value).toEqual({ "11410": ["B", "A"] });
    expect(
      fake.items.get(composite("user-1", "courses", tuple("11410", "C")))
        ?.deletedAt,
    ).toEqual(new Date(1_700_000_301_000));
  });
});
