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
    const { createKvStorageApp } = await import("./kv_storage");
    const app = createKvStorageApp({
      mode: "postgres",
      auth: fakeAuth,
      rateLimit: noRateLimit,
      courseItemsStore,
      userStore,
    });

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
    const { createKvStorageApp } = await import("./kv_storage");
    const app = createKvStorageApp({
      mode: "postgres",
      auth: fakeAuth,
      rateLimit: noRateLimit,
      courseItemsStore,
    });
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
    const { createKvStorageApp } = await import("./kv_storage");
    const app = createKvStorageApp({
      mode: "postgres",
      auth: fakeAuth,
      rateLimit: noRateLimit,
      courseItemsStore,
      userStore,
    });

    const response = await app.request(
      jsonRequest("/courses", {
        value: { "11410": ["legacy-course"] },
        updatedAt: 90,
        lastModified: 80,
        deviceId: "old-device",
        merge: false,
      }),
    );
    expect(response.status).toBe(200);
    expect(translatedCalls).toEqual([
      ["user-1", { "11410": ["legacy-course"] }, 90, 80],
    ]);
    expect(shadows).toEqual([["user-1", "courses"]]);
  });
});
