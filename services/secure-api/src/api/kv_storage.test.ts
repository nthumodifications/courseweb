import { describe, expect, test } from "bun:test";
import type { MiddlewareHandler } from "hono";
import { mergeSyncedValue, validKeys } from "./kv_storage_contract";
import type {
  KeyedItemStore,
  KeyedItemsResult,
} from "../storage/courseItemsStore";
import type { UserStore } from "../storage/userStore";

const fakeAuth: MiddlewareHandler<any> = async (c, next) => {
  c.set("user", { userId: "user-1" });
  await next();
};
const noRateLimit: MiddlewareHandler<any> = async (_c, next) => next();
const jsonRequest = (path: string, body: unknown) =>
  new Request(`http://test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const createAppWithItemFlag = async (
  dependencies: Parameters<
    (typeof import("./kv_storage"))["createKvStorageApp"]
  >[0],
  flag: string | undefined,
) => {
  const previous = process.env["KV_COURSES_ITEMS"];
  if (flag === undefined) delete process.env["KV_COURSES_ITEMS"];
  else process.env["KV_COURSES_ITEMS"] = flag;
  try {
    const { createKvStorageApp } = await import("./kv_storage");
    return createKvStorageApp(dependencies);
  } finally {
    if (previous === undefined) delete process.env["KV_COURSES_ITEMS"];
    else process.env["KV_COURSES_ITEMS"] = previous;
  }
};

const emptyResult: KeyedItemsResult = {
  rev: 3,
  items: [],
  hasMore: false,
  value: {},
  changed: false,
};
const makeItemStore = (overrides: Partial<KeyedItemStore> = {}) =>
  ({
    pull: async () => emptyResult,
    push: async () => emptyResult,
    applyLegacyWrite: async () => ({ value: {}, changed: false }),
    ...overrides,
  }) satisfies KeyedItemStore;

const customItem = {
  id: "custom-1",
  title: "Custom class",
  color: "#123456",
  slots: [{ day: 0, start: "09:00", end: "10:00" }],
};
const gradeEntry = {
  id: "grade-1",
  courseName: "Calculus",
  credits: 3,
  score: 92,
  letterGrade: "A+" as const,
};
const gradeSemester = {
  id: "sem-1",
  name: "113-1",
  gpa: 3.9,
  credits: 18,
  cumulativeGpa: null,
};
const gradebook = {
  entries: [gradeEntry],
  semesters: [gradeSemester],
  baseline: { currentGpa: "3.85", completedCredits: "45" },
};

describe("KV timetable custom-item contract", () => {
  test("rejects an invalid KV store mode while constructing the app", async () => {
    const { createKvStorageApp } = await import("./kv_storage");
    expect(() => createKvStorageApp({ mode: "invalid" } as never)).toThrow(
      "Invalid KV_STORE_MODE=invalid; expected firestore, dual, postgres-primary, or postgres",
    );
  });

  test("allows the supported and existing KV keys", () => {
    expect(validKeys).toContain("timetable_custom_items");
    expect(validKeys).toContain("course_favourites");
    expect(validKeys).toContain("grades");
    expect(validKeys).toContain("timetable-display-settings");
  });

  test("legacy merge contract preserves the stored shape", () => {
    expect(
      mergeSyncedValue(
        "timetable_custom_items",
        {
          "11410": [
            { id: "keep", title: "Keep" },
            { id: "edit", title: "Old" },
          ],
        },
        {
          "11410": [
            { id: "new", title: "New" },
            { id: "edit", title: "Edited" },
          ],
        },
      ),
    ).toEqual({
      "11410": [
        { id: "keep", title: "Keep" },
        { id: "edit", title: "Edited" },
        { id: "new", title: "New" },
      ],
    });
    expect(
      mergeSyncedValue("course_favourites", ["A", "B"], ["B", "C"]),
    ).toEqual(["A", "B", "C"]);
    expect(
      mergeSyncedValue(
        "grades",
        {
          entries: [gradeEntry],
          semesters: [gradeSemester],
          baseline: { currentGpa: "3.8", completedCredits: "" },
        },
        {
          entries: [{ ...gradeEntry, id: "grade-2", courseName: "Physics" }],
          semesters: [],
          baseline: { currentGpa: "", completedCredits: "60" },
        },
      ),
    ).toEqual({
      entries: [
        gradeEntry,
        { ...gradeEntry, id: "grade-2", courseName: "Physics" },
      ],
      semesters: [gradeSemester],
      baseline: { currentGpa: "3.8", completedCredits: "60" },
    });
  });
});

describe("keyed item KV protocol", () => {
  test("routes pull and push for each supported key through one store", async () => {
    const calls: unknown[] = [];
    const result = { ...emptyResult, value: ["CS101"] };
    const itemStore = makeItemStore({
      pull: async (_userId, key, sinceRev) => {
        calls.push(["pull", key, sinceRev]);
        return {
          ...result,
          value: key === "course_favourites" ? ["CS101"] : {},
        };
      },
      push: async (_userId, key, baseRev, operations) => {
        calls.push(["push", key, baseRev, operations]);
        return result;
      },
    });
    const app = await createAppWithItemFlag(
      { mode: "postgres", auth: fakeAuth, rateLimit: noRateLimit, itemStore },
      "on",
    );
    const operations = [
      {
        key: "courses",
        itemId: JSON.stringify(["11410", "CS101"]),
        value: { semester: "11410", courseId: "CS101" },
        position: 0,
      },
      {
        key: "course_favourites",
        itemId: "CS101",
        value: "CS101",
        position: 0,
      },
      {
        key: "timetable_custom_items",
        itemId: JSON.stringify(["11410", "custom-1"]),
        value: customItem,
        position: 0,
      },
      {
        key: "grades",
        itemId: JSON.stringify(["entry", "grade-1"]),
        value: gradeEntry,
        position: 0,
      },
      {
        key: "grades",
        itemId: JSON.stringify(["semester", "sem-1"]),
        value: gradeSemester,
        position: 0,
      },
      {
        key: "grades",
        itemId: JSON.stringify(["baseline", "currentGpa"]),
        value: "3.85",
        position: null,
      },
    ] as const;

    for (const { key, itemId, value, position } of operations) {
      const pull = await app.request(
        `http://test/items/${key}/pull?sinceRev=2`,
      );
      expect(pull.status).toBe(200);
      const push = await app.request(
        jsonRequest(`/items/${key}/push`, {
          baseRev: 2,
          operations: [{ type: "put", itemId, value, position }],
        }),
      );
      expect(push.status).toBe(200);
    }
    expect(calls.map((call) => (call as unknown[]).slice(0, 3))).toEqual([
      ["pull", "courses", 2],
      ["push", "courses", 2],
      ["pull", "course_favourites", 2],
      ["push", "course_favourites", 2],
      ["pull", "timetable_custom_items", 2],
      ["push", "timetable_custom_items", 2],
      ["pull", "grades", 2],
      ["push", "grades", 2],
      ["pull", "grades", 2],
      ["push", "grades", 2],
      ["pull", "grades", 2],
      ["push", "grades", 2],
    ]);
  });

  test("restricts route keys and validates key-specific item values", async () => {
    const app = await createAppWithItemFlag(
      {
        mode: "postgres",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        itemStore: makeItemStore(),
      },
      "true",
    );
    const unsupported = await app.request(
      "http://test/items/timetable_theme/pull?sinceRev=0",
    );
    expect(unsupported.status).toBe(400);
    const badGradeBaselinePosition = await app.request(
      jsonRequest("/items/grades/push", {
        baseRev: 0,
        operations: [
          {
            type: "put",
            itemId: JSON.stringify(["baseline", "currentGpa"]),
            value: "3.85",
            position: 0,
          },
        ],
      }),
    );
    expect(badGradeBaselinePosition.status).toBe(400);
    const badGradeEntry = await app.request(
      jsonRequest("/items/grades/push", {
        baseRev: 0,
        operations: [
          {
            type: "put",
            itemId: JSON.stringify(["entry", "grade-1"]),
            value: { ...gradeEntry, score: null, letterGrade: null },
            position: 0,
          },
        ],
      }),
    );
    expect(badGradeEntry.status).toBe(400);
    const badGradeBaselineKey = await app.request(
      jsonRequest("/items/grades/push", {
        baseRev: 0,
        operations: [
          {
            type: "put",
            itemId: JSON.stringify(["baseline", "unknownField"]),
            value: "3.85",
            position: null,
          },
        ],
      }),
    );
    expect(badGradeBaselineKey.status).toBe(400);
    const badCourseItem = await app.request(
      jsonRequest("/items/courses/push", {
        baseRev: 0,
        operations: [
          {
            type: "put",
            itemId: "wrong",
            value: { semester: "11410", courseId: "CS101" },
            position: 0,
          },
        ],
      }),
    );
    expect(badCourseItem.status).toBe(400);
    const badCustomItem = await app.request(
      jsonRequest("/items/timetable_custom_items/push", {
        baseRev: 0,
        operations: [
          {
            type: "put",
            itemId: JSON.stringify(["11410", "bad"]),
            value: {
              ...customItem,
              slots: [{ day: 8, start: "09:00", end: "10:00" }],
            },
            position: 0,
          },
        ],
      }),
    );
    expect(badCustomItem.status).toBe(400);
    const wrongKeyShape = await app.request(
      jsonRequest("/items/course_favourites/push", {
        baseRev: 0,
        operations: [
          {
            type: "put",
            itemId: JSON.stringify(["11410", "CS101"]),
            value: { semester: "11410", courseId: "CS101" },
            position: 0,
          },
        ],
      }),
    );
    expect(wrongKeyShape.status).toBe(400);
  });

  test("rejects duplicate and oversized operation batches", async () => {
    const app = await createAppWithItemFlag(
      {
        mode: "postgres",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        itemStore: makeItemStore(),
      },
      "true",
    );
    const duplicate = await app.request(
      jsonRequest("/items/courses/push", {
        baseRev: 0,
        operations: [
          { type: "delete", itemId: JSON.stringify(["11410", "CS101"]) },
          { type: "delete", itemId: JSON.stringify(["11410", "CS101"]) },
        ],
      }),
    );
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toEqual({
      error: "duplicate_item_operation",
    });

    const oversized = await app.request(
      jsonRequest("/items/course_favourites/push", {
        baseRev: 0,
        operations: Array.from({ length: 1_001 }, (_, index) => ({
          type: "delete",
          itemId: `CS${index}`,
        })),
      }),
    );
    expect(oversized.status).toBe(400);
    expect(await oversized.json()).toEqual({ error: "too_many_items" });
  });

  test("translates legacy whole-value writes for every item key", async () => {
    const translatedCalls: unknown[] = [];
    const shadows: unknown[] = [];
    const itemStore = makeItemStore({
      applyLegacyWrite: async (...args) => {
        translatedCalls.push(args);
        return { value: {}, changed: true };
      },
    });
    const userStore: UserStore = {
      get: async () => undefined,
      list: async () => [],
      put: async () => true,
      refreshShadow: async (...args) => {
        shadows.push(args);
      },
    };
    const app = await createAppWithItemFlag(
      {
        mode: "postgres",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        itemStore,
        userStore,
      },
      "true",
    );
    const writes = [
      ["courses", { "11410": ["CS101"] }],
      ["course_favourites", ["CS101"]],
      ["timetable_custom_items", { "11410": [customItem] }],
      ["grades", gradebook],
    ] as const;
    for (const [key, value] of writes) {
      const response = await app.request(
        jsonRequest(`/${key}`, {
          value,
          updatedAt: 90,
          lastModified: 80,
          merge: true,
        }),
      );
      expect(response.status).toBe(200);
    }
    expect(translatedCalls).toEqual(
      writes.map(([key, value]) => ["user-1", key, value, 90, 80, true]),
    );
    expect(shadows).toEqual(writes.map(([key]) => ["user-1", key]));
  });

  test("flag off preserves legacy blob writes and disables item routes", async () => {
    const puts: unknown[] = [];
    const translations: unknown[] = [];
    const itemStore = makeItemStore({
      applyLegacyWrite: async (...args) => {
        translations.push(args);
        return { value: {}, changed: true };
      },
    });
    const userStore: UserStore = {
      get: async () => undefined,
      list: async () => [],
      put: async (...args) => {
        puts.push(args);
        return true;
      },
    };
    const app = await createAppWithItemFlag(
      {
        mode: "postgres",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        itemStore,
        userStore,
      },
      undefined,
    );
    const legacyValues = [
      ["courses", { "11410": ["CS101"] }],
      ["course_favourites", ["CS101"]],
      ["timetable_custom_items", { "11410": [customItem] }],
      ["grades", gradebook],
    ] as const;
    const legacyResponses = [];
    for (const [key, value] of legacyValues) {
      legacyResponses.push(
        await app.request(
          jsonRequest(`/${key}`, {
            value,
            lastModified: 10,
            updatedAt: 11,
            deviceId: "device-a",
            merge: true,
          }),
        ),
      );
    }
    const pulls = await Promise.all(
      legacyValues.map(([key]) =>
        app.request(`http://test/items/${key}/pull?sinceRev=0`),
      ),
    );
    const pushes = await Promise.all(
      legacyValues.map(([key]) =>
        app.request(
          jsonRequest(`/items/${key}/push`, { baseRev: 0, operations: [] }),
        ),
      ),
    );

    expect(legacyResponses.map((response) => response.status)).toEqual([
      200, 200, 200, 200,
    ]);
    expect(puts).toEqual(
      legacyValues.map(([key, value]) => [
        "user-1",
        key,
        { value, lastModified: 10, updatedAt: 11, deviceId: "device-a" },
        { merge: true },
      ]),
    );
    expect(translations).toEqual([]);
    expect(pulls.map((response) => response.status)).toEqual([
      503, 503, 503, 503,
    ]);
    expect(pushes.map((response) => response.status)).toEqual([
      503, 503, 503, 503,
    ]);
    expect(await pulls[0]?.json()).toEqual({
      error: "courses_item_sync_unavailable",
    });
  });

  test("dual mode ignores the item flag and keeps Firestore-primary writes", async () => {
    const puts: unknown[] = [];
    const userStore: UserStore = {
      get: async () => undefined,
      list: async () => [],
      put: async (...args) => {
        puts.push(args);
        return true;
      },
    };
    const app = await createAppWithItemFlag(
      {
        mode: "dual",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        itemStore: makeItemStore(),
        userStore,
      },
      "true",
    );
    const legacy = await app.request(
      jsonRequest("/courses", {
        value: { "11410": ["local"] },
        lastModified: 10,
        merge: true,
      }),
    );
    const pull = await app.request("http://test/items/courses/pull?sinceRev=0");
    expect(legacy.status).toBe(200);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.[3]).toEqual({ merge: true });
    expect(pull.status).toBe(503);
  });
});
