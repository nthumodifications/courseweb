import { describe, expect, test } from "bun:test";
import type { MiddlewareHandler } from "hono";
import { mergeSyncedValue, validKeys } from "./kv_storage_contract";
import type { CourseItemsStore } from "../storage/courseItemsStore";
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

const createAppWithCourseItemsFlag = async (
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

describe("KV timetable custom-item contract", () => {
  test("rejects an invalid KV store mode while constructing the app", async () => {
    const { createKvStorageApp } = await import("./kv_storage");

    expect(() => createKvStorageApp({ mode: "invalid" } as never)).toThrow(
      "Invalid KV_STORE_MODE=invalid; expected firestore, dual, postgres-primary, or postgres",
    );
  });

  test("allows the custom timetable storage key", () => {
    expect(validKeys).toContain("timetable_custom_items");
  });

  test("allows the self-reported grades storage key", () => {
    expect(validKeys).toContain("grades");
  });

  test("allows the timetable display settings storage key", () => {
    expect(validKeys).toContain("timetable-display-settings");
  });

  test("merges custom items by id and lets incoming edits win", () => {
    expect(
      mergeSyncedValue(
        "timetable_custom_items",
        {
          "11410": [
            { id: "keep", title: "Keep" },
            { id: "edit", title: "Old title" },
          ],
        },
        {
          "11410": [
            { id: "new", title: "New" },
            { id: "edit", title: "New title" },
          ],
        },
      ),
    ).toEqual({
      "11410": [
        { id: "keep", title: "Keep" },
        { id: "edit", title: "New title" },
        { id: "new", title: "New" },
      ],
    });
  });
});

describe("course item KV protocol", () => {
  const result = {
    rev: 3,
    items: [
      {
        semester: "11410",
        courseId: "CS101",
        position: 0,
        rev: 3,
        deletedAt: null,
      },
    ],
    hasMore: false,
    value: { "11410": ["CS101"] },
    changed: false,
  };

  test("validates authenticated pull and push item endpoints", async () => {
    const calls: unknown[] = [];
    const courseItemsStore: CourseItemsStore = {
      pull: async (_userId, sinceRev) => {
        calls.push(["pull", sinceRev]);
        return result;
      },
      push: async (_userId, baseRev, operations) => {
        calls.push(["push", baseRev, operations]);
        return result;
      },
      applyLegacyWrite: async () => ({ value: result.value, changed: false }),
    };
    const userStore: UserStore = {
      get: async () => undefined,
      list: async () => [],
      put: async () => true,
    };
    const app = await createAppWithCourseItemsFlag(
      {
        mode: "postgres",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        courseItemsStore,
        userStore,
      },
      "on",
    );

    const pull = await app.request("http://test/items/courses/pull?sinceRev=2");
    expect(pull.status).toBe(200);
    expect(await pull.json()).toEqual({
      rev: 3,
      items: result.items,
      hasMore: false,
    });
    const push = await app.request(
      jsonRequest("/items/courses/push", {
        baseRev: 2,
        operations: [
          { type: "put", semester: "11410", courseId: "CS101", position: 0 },
        ],
      }),
    );
    expect(push.status).toBe(200);
    expect(calls).toEqual([
      ["pull", 2],
      [
        "push",
        2,
        [{ type: "put", semester: "11410", courseId: "CS101", position: 0 }],
      ],
    ]);
  });

  test("rejects duplicate and oversized operation batches", async () => {
    const courseItemsStore: CourseItemsStore = {
      pull: async () => result,
      push: async () => result,
      applyLegacyWrite: async () => ({ value: result.value, changed: false }),
    };
    const app = await createAppWithCourseItemsFlag(
      {
        mode: "postgres",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        courseItemsStore,
      },
      "true",
    );
    const duplicate = await app.request(
      jsonRequest("/items/courses/push", {
        baseRev: 0,
        operations: [
          { type: "delete", semester: "11410", courseId: "CS101" },
          { type: "delete", semester: "11410", courseId: "CS101" },
        ],
      }),
    );
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toEqual({
      error: "duplicate_item_operation",
    });

    const oversized = await app.request(
      jsonRequest("/items/courses/push", {
        baseRev: 0,
        operations: Array.from({ length: 1_001 }, (_, index) => ({
          type: "delete",
          semester: "11410",
          courseId: `CS${index}`,
        })),
      }),
    );
    expect(oversized.status).toBe(400);
    expect(await oversized.json()).toEqual({ error: "too_many_items" });
  });

  test("translates a legacy whole-value write and persists the derived blob", async () => {
    const translatedCalls: unknown[] = [];
    const shadows: unknown[] = [];
    const courseItemsStore: CourseItemsStore = {
      pull: async () => result,
      push: async () => result,
      applyLegacyWrite: async (...args) => {
        translatedCalls.push(args);
        return { value: { "11410": ["server-current"] }, changed: true };
      },
    };
    const userStore: UserStore = {
      get: async () => undefined,
      list: async () => [],
      put: async () => true,
      refreshShadow: async (...args) => {
        shadows.push(args);
      },
    };
    const app = await createAppWithCourseItemsFlag(
      {
        mode: "postgres",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        courseItemsStore,
        userStore,
      },
      "true",
    );

    const response = await app.request(
      jsonRequest("/courses", {
        value: { "11410": ["legacy-course"] },
        updatedAt: 90,
        lastModified: 80,
        deviceId: "old-device",
        merge: true,
      }),
    );
    expect(response.status).toBe(200);
    expect(translatedCalls).toEqual([
      ["user-1", { "11410": ["legacy-course"] }, 90, 80, true],
    ]);
    expect(shadows).toEqual([["user-1", "courses"]]);
  });

  test("off keeps the legacy store.put path and disables item routes", async () => {
    const puts: unknown[] = [];
    const translations: unknown[] = [];
    const courseItemsStore: CourseItemsStore = {
      pull: async () => result,
      push: async () => result,
      applyLegacyWrite: async (...args) => {
        translations.push(args);
        return { value: result.value, changed: true };
      },
    };
    const userStore: UserStore = {
      get: async () => undefined,
      list: async () => [],
      put: async (...args) => {
        puts.push(args);
        return true;
      },
    };
    const app = await createAppWithCourseItemsFlag(
      {
        mode: "postgres",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        courseItemsStore,
        userStore,
      },
      undefined,
    );

    const legacy = await app.request(
      jsonRequest("/courses", {
        value: { "11410": ["local"] },
        lastModified: 10,
        updatedAt: 11,
        deviceId: "device-a",
        merge: true,
      }),
    );
    const pull = await app.request("http://test/items/courses/pull?sinceRev=0");
    const push = await app.request(
      jsonRequest("/items/courses/push", { baseRev: 0, operations: [] }),
    );

    expect(legacy.status).toBe(200);
    expect(puts).toEqual([
      [
        "user-1",
        "courses",
        {
          value: { "11410": ["local"] },
          lastModified: 10,
          updatedAt: 11,
          deviceId: "device-a",
        },
        { merge: true },
      ],
    ]);
    expect(translations).toEqual([]);
    expect(pull.status).toBe(503);
    expect(push.status).toBe(503);
  });

  test("dual mode ignores the item flag and keeps Firestore-primary writes", async () => {
    const puts: unknown[] = [];
    const courseItemsStore: CourseItemsStore = {
      pull: async () => result,
      push: async () => result,
      applyLegacyWrite: async () => ({ value: result.value, changed: true }),
    };
    const userStore: UserStore = {
      get: async () => undefined,
      list: async () => [],
      put: async (...args) => {
        puts.push(args);
        return true;
      },
    };
    const app = await createAppWithCourseItemsFlag(
      {
        mode: "dual",
        auth: fakeAuth,
        rateLimit: noRateLimit,
        courseItemsStore,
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
