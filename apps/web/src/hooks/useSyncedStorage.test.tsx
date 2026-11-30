import {
  act,
  createElement,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, mock, test } from "bun:test";
import { captureGlobalState } from "@/test-utils/global-state";
import {
  nextStorageValue,
  persistStorageValue,
  subscribeToStorageEvents,
} from "@/test-utils/storage-events";
import {
  getCourseBackupKey,
  getSyncedStorageNamespace,
  listCourseBackups,
  restoreCourseBackup,
  saveCourseBackup,
  getSyncedStorageBackupKey,
  getSyncedStorageKey,
  mergeCourseStorage,
  mergeStringArray,
  reconcileSyncedData,
  toSyncedItems,
  type ItemSyncKey,
  type SyncedItemChange,
  type SyncedItemOperation,
} from "./syncedStorage";

process.env.VITE_NTHUMODS_AUTH_URL ??= "https://auth.example.test";

const get = mock(
  async () =>
    new Response(JSON.stringify({ error: "key unavailable" }), { status: 400 }),
);
const post = mock(async () => new Response(null, { status: 200 }));
type FakeItemState = { rev: number; items: Map<string, SyncedItemChange> };
const fakeItemServer = (() => {
  const states = new Map<string, FakeItemState>();
  const stateFor = (key: string) => {
    let state = states.get(key);
    if (!state) {
      state = { rev: 0, items: new Map() };
      states.set(key, state);
    }
    return state;
  };
  const response = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status });

  return {
    reset: () => states.clear(),
    seed: (
      key: ItemSyncKey,
      itemId: string,
      value: unknown,
      position: number | null,
      deletedAt: number | null = null,
    ) => {
      const state = stateFor(key);
      state.rev += 1;
      state.items.set(itemId, {
        itemId,
        value,
        position,
        rev: state.rev,
        deletedAt,
      });
      return state.rev;
    },
    seedValue: (key: ItemSyncKey, value: unknown) => {
      let lastRev = 0;
      for (const item of toSyncedItems(key, value)) {
        lastRev = fakeItemServer.seed(
          key,
          item.itemId,
          item.value,
          item.position,
        );
      }
      return lastRev;
    },
    pull: async (input: unknown) => {
      const request = input as {
        param: { key: ItemSyncKey };
        query: { sinceRev: string };
      };
      const state = stateFor(request.param.key);
      const sinceRev = Number(request.query.sinceRev);
      return response({
        rev: state.rev,
        items: [...state.items.values()].filter((item) => item.rev > sinceRev),
        hasMore: false,
      });
    },
    push: async (input: unknown) => {
      const request = input as {
        param: { key: ItemSyncKey };
        json: { baseRev: number; operations: SyncedItemOperation[] };
      };
      const state = stateFor(request.param.key);
      for (const operation of request.json.operations) {
        const current = state.items.get(operation.itemId);
        if (current && current.rev > request.json.baseRev) continue;
        state.rev += 1;
        state.items.set(operation.itemId, {
          itemId: operation.itemId,
          value:
            operation.type === "put"
              ? operation.value
              : (current?.value ?? null),
          position:
            operation.type === "put"
              ? operation.position
              : (current?.position ?? null),
          rev: state.rev,
          deletedAt: operation.type === "delete" ? Date.now() : null,
        });
      }
      return response({ rev: state.rev, items: [], hasMore: false });
    },
    changes: (key: ItemSyncKey) => [...stateFor(key).items.values()],
  };
})();
const pullCourseItems = mock(async (input: unknown) =>
  fakeItemServer.pull(input),
);
const pushCourseItems = mock(async (input: unknown) =>
  fakeItemServer.push(input),
);
const courseItemId = (semester: string, courseId: string) =>
  JSON.stringify([semester, courseId]);
const courseChange = (
  semester: string,
  courseId: string,
  position: number,
  rev: number,
  deletedAt: number | null = null,
) => ({
  itemId: courseItemId(semester, courseId),
  value: { semester, courseId },
  position,
  rev,
  deletedAt,
});
const user = {
  access_token: "test-access-token",
  expires_at: 1,
  profile: { name: "Test User", sub: "account-a" },
};
const authState: {
  isAuthenticated: boolean;
  user: typeof user | undefined;
} = { isAuthenticated: true, user };
const actualOidcContext = await import("react-oidc-context");
const actualAuth = await import("@/config/auth");
const actualUsehooksTs = await import("usehooks-ts");
const protocolModes = [
  { label: "blob protocol", itemSync: false },
  { label: "item protocol", itemSync: true },
] as const;
const configuredItemSync = process.env.VITE_KV_COURSES_ITEMS_SYNC === "true";
let itemSyncEnabled = configuredItemSync;
const testInBothProtocols = (
  name: string,
  run: (itemProtocol: boolean) => Promise<void>,
) => {
  for (const protocol of protocolModes) {
    test(`${name} (${protocol.label})`, async () => {
      itemSyncEnabled = protocol.itemSync;
      await run(protocol.itemSync);
    });
  }
};

const restoreGlobals = captureGlobalState([
  "window",
  "document",
  "navigator",
  "StorageEvent",
  "IS_REACT_ACT_ENVIRONMENT",
]);
let activeDom: JSDOM | undefined;

type SyncStatus = {
  uploading: boolean;
  uploadFailed: boolean;
  lastSyncedAt: number | null;
};

type HookResult = readonly [unknown, unknown, boolean, boolean, SyncStatus];

const setupDom = () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "http://localhost/",
  });
  activeDom = dom;
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    StorageEvent: dom.window.StorageEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return dom;
};

const setupSignedInStorage = (key: string, value: unknown) => {
  setupDom();
  window.localStorage.setItem("nthumods_device_id", "device-a");
  const storageKey = getSyncedStorageKey(key, user.profile.sub);
  window.localStorage.setItem(storageKey, JSON.stringify(value));
  return storageKey;
};

const renderSyncedStorage = async (
  hook: () => HookResult,
  options: { initialQueryData?: unknown; staleTime?: number } = {},
) => {
  let result: HookResult | undefined;
  const Probe = () => {
    result = hook();
    return null;
  };
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: options.staleTime ?? 0 },
    },
  });
  if (options.initialQueryData !== undefined) {
    queryClient.setQueryData(
      ["kv", user.profile.sub, user.expires_at, "courses"],
      options.initialQueryData,
    );
  }
  const root = createRoot(document.createElement("div"));

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(Probe),
      ),
    );
  });

  return {
    getResult: () => result,
    queryClient,
    root,
    rerender: async () => {
      await act(async () => {
        root.render(
          createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(Probe),
          ),
        );
      });
    },
  };
};

const waitForResult = async (
  getResult: () => HookResult | undefined,
  predicate: (result: HookResult | undefined) => boolean = (result) =>
    Boolean(result?.[3]),
) => {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (predicate(getResult())) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
};

const renderAfterUploadFailure = async (remoteResponse: Response) => {
  get.mockImplementationOnce(async () => remoteResponse);
  post.mockImplementationOnce(async () => new Response(null, { status: 500 }));

  const rendered = await renderSyncedStorage(() =>
    useSyncedStorage("timetable_theme", { source: "default" }),
  );
  await waitForResult(rendered.getResult, (result) => result?.[2] === true);
  const updateData = rendered.getResult()?.[1] as (value: {
    source: string;
  }) => void;
  await act(async () => {
    updateData({ source: "edited" });
  });
  await waitForResult(
    rendered.getResult,
    (result) => result?.[4]?.uploadFailed === true,
  );

  return rendered;
};

const cleanupSyncedStorage = async ({
  root,
  queryClient,
}: Awaited<ReturnType<typeof renderSyncedStorage>>) => {
  await act(async () => root.unmount());
  queryClient.clear();
};

mock.module("react-oidc-context", () => ({
  useAuth: () => authState,
}));
mock.module("@/config/auth", () => ({
  default: {
    api: {
      kv: {
        ":key": { $get: get, $post: post },
        items: {
          ":key": {
            pull: { $get: pullCourseItems },
            push: { $post: pushCourseItems },
          },
        },
      },
    },
  },
}));
mock.module("./syncedStorageFeatureFlags", () => ({
  isSyncedStorageItemSyncEnabled: () => itemSyncEnabled,
}));

const readLocalValue = <T,>(
  key: string,
  fallback: () => T,
  deserialize: (value: string) => T = JSON.parse,
): T => {
  if (typeof window === "undefined") return fallback();
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return fallback();
  }
  if (!raw) return fallback();
  try {
    return deserialize(raw);
  } catch {
    return fallback();
  }
};

const useTestLocalStorage = <T,>(
  key: string,
  initialValue: T,
  options?: { deserializer?: (value: string) => T },
): [T, (next: T | ((previous: T) => T)) => void] => {
  const initialValueRef = useRef(initialValue);
  initialValueRef.current = initialValue;
  const read = () =>
    readLocalValue(key, () => initialValueRef.current, options?.deserializer);
  const [value, setValue] = useState(read);
  const keyRef = useRef(key);
  useEffect(() => {
    if (keyRef.current === key) return;
    keyRef.current = key;
    setValue(read());
  }, [key]);
  const update = useCallback(
    (next: T | ((previous: T) => T)) => {
      const nextValue = nextStorageValue(next, read);
      persistStorageValue(key, nextValue);
      window.dispatchEvent(new window.StorageEvent("local-storage", { key }));
      setValue(nextValue);
    },
    [key],
  );
  useEffect(() => subscribeToStorageEvents(key, read, setValue), [key]);
  return [value, update];
};

mock.module("usehooks-ts", () => ({
  ...actualUsehooksTs,
  useLocalStorage: useTestLocalStorage,
}));

const { default: useSyncedStorage } = await import("./useSyncedStorage");
mock.module("usehooks-ts", () => actualUsehooksTs);
mock.module("react-oidc-context", () => actualOidcContext);
mock.module("@/config/auth", () => actualAuth);

describe("useSyncedStorage remote read states", () => {
  afterEach(() => {
    authState.isAuthenticated = true;
    authState.user = user;
    user.expires_at = 1;
    activeDom?.window.close();
    activeDom = undefined;
    restoreGlobals();
    itemSyncEnabled = configuredItemSync;
    fakeItemServer.reset();
    get.mockReset();
    post.mockReset();
    pullCourseItems.mockReset();
    pushCourseItems.mockReset();
    get.mockImplementation(
      async () =>
        new Response(JSON.stringify({ error: "key unavailable" }), {
          status: 400,
        }),
    );
    post.mockImplementation(async () => new Response(null, { status: 200 }));
    pushCourseItems.mockImplementation(async (input: unknown) =>
      fakeItemServer.push(input),
    );
    pullCourseItems.mockImplementation(async (input: unknown) =>
      fakeItemServer.pull(input),
    );
  });

  test("upgrades a raw anonymous courses record while retaining all semesters", async () => {
    setupDom();
    authState.isAuthenticated = false;
    authState.user = undefined;
    const legacyCourses = {
      "11310": ["11310-COURSE"],
      "11410": ["11410-COURSE"],
      "11510": ["11510-COURSE"],
    };
    window.localStorage.setItem("courses", JSON.stringify(legacyCourses));

    const rendered = await renderSyncedStorage(() =>
      useSyncedStorage("courses", {}, mergeCourseStorage),
    );
    await waitForResult(
      rendered.getResult,
      (result) =>
        Object.keys((result?.[0] as Record<string, string[]>) ?? {}).length ===
        3,
    );

    expect(rendered.getResult()?.[0]).toEqual(legacyCourses);
    expect(window.localStorage.getItem("courses")).toBe(
      JSON.stringify(legacyCourses),
    );

    await cleanupSyncedStorage(rendered);
  });

  if (process.env.VITE_KV_COURSES_ITEMS_SYNC === "true") {
    test("first item sync pulls the server first and pushes only genuinely new local items", async () => {
      itemSyncEnabled = true;
      setupSignedInStorage("courses", {
        value: {
          "11410": ["SERVER-B", "LOCAL-NEW", "DELETED-REMOTE", "SERVER-A"],
        },
        lastModified: 100,
        updatedAt: 100,
        deviceId: "device-a",
      });
      pullCourseItems
        .mockImplementationOnce(async () => {
          return new Response(
            JSON.stringify({
              rev: 3,
              hasMore: false,
              items: [
                courseChange("11410", "SERVER-A", 0, 1),
                courseChange("11410", "SERVER-B", 1, 2),
                courseChange("11410", "DELETED-REMOTE", 2, 3, 500),
              ],
            }),
            { status: 200 },
          );
        })
        .mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                rev: 4,
                hasMore: false,
                items: [
                  courseChange("11410", "SERVER-A", 0, 1),
                  courseChange("11410", "SERVER-B", 1, 2),
                  courseChange("11410", "DELETED-REMOTE", 2, 3, 500),
                  courseChange("11410", "LOCAL-NEW", 2, 4),
                ],
              }),
              { status: 200 },
            ),
        )
        .mockImplementation(
          async () =>
            new Response(
              JSON.stringify({ rev: 4, items: [], hasMore: false }),
              {
                status: 200,
              },
            ),
        );
      pushCourseItems.mockImplementationOnce(async (..._args: unknown[]) => {
        expect(pullCourseItems.mock.calls).toHaveLength(1);
        return new Response(
          JSON.stringify({ rev: 4, items: [], hasMore: false }),
          { status: 200 },
        );
      });

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("courses", {}, mergeCourseStorage),
      );
      await waitForResult(
        rendered.getResult,
        (result) =>
          result?.[2] === true &&
          JSON.stringify(result[0]) ===
            JSON.stringify({ "11410": ["SERVER-A", "SERVER-B", "LOCAL-NEW"] }),
      );

      expect(pushCourseItems.mock.calls).toHaveLength(1);
      expect(pushCourseItems.mock.calls[0]?.[0]).toMatchObject({
        json: {
          baseRev: 0,
          operations: [
            {
              type: "put",
              itemId: courseItemId("11410", "LOCAL-NEW"),
              value: { semester: "11410", courseId: "LOCAL-NEW" },
              position: 2,
            },
          ],
        },
      });
      expect(pullCourseItems.mock.calls[0]?.[0]).toMatchObject({
        param: { key: "courses" },
        query: { sinceRev: "0" },
      });
      await cleanupSyncedStorage(rendered);
    });

    test("pushes local course edits as item operations and stores the server revision", async () => {
      itemSyncEnabled = true;
      const storageKey = setupSignedInStorage("courses", {
        value: { "11410": ["LOCAL-COURSE"] },
        lastModified: 100,
        updatedAt: 100,
        deviceId: "device-a",
      });
      pullCourseItems
        .mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({ rev: 0, items: [], hasMore: false }),
              {
                status: 200,
              },
            ),
        )
        .mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                rev: 1,
                hasMore: false,
                items: [courseChange("11410", "LOCAL-COURSE", 0, 1)],
              }),
              { status: 200 },
            ),
        );

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("courses", {}, mergeCourseStorage),
      );
      await waitForResult(
        rendered.getResult,
        (result) =>
          result?.[2] === true &&
          (result[0] as Record<string, string[]>)["11410"]?.[0] ===
            "LOCAL-COURSE",
      );

      expect(pushCourseItems.mock.calls).toHaveLength(1);
      expect(pushCourseItems.mock.calls[0]?.[0]).toMatchObject({
        json: {
          baseRev: 0,
          operations: [
            {
              type: "put",
              itemId: courseItemId("11410", "LOCAL-COURSE"),
              value: { semester: "11410", courseId: "LOCAL-COURSE" },
              position: 0,
            },
          ],
        },
      });
      expect(
        JSON.parse(
          window.localStorage.getItem(`${storageKey}__items-v1`) ?? "{}",
        ),
      ).toEqual({
        lastRev: 1,
        baseValue: { "11410": ["LOCAL-COURSE"] },
      });
      await cleanupSyncedStorage(rendered);
    });

    test("first favourites sync pulls first and pushes only additions", async () => {
      itemSyncEnabled = true;
      setupSignedInStorage("course_favourites", {
        value: ["DELETED", "LOCAL-NEW", "REMOTE"],
        lastModified: 100,
        updatedAt: 100,
        deviceId: "device-a",
      });
      pullCourseItems
        .mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                rev: 2,
                hasMore: false,
                items: [
                  {
                    itemId: "REMOTE",
                    value: "REMOTE",
                    position: 0,
                    rev: 1,
                    deletedAt: null,
                  },
                  {
                    itemId: "DELETED",
                    value: "DELETED",
                    position: 1,
                    rev: 2,
                    deletedAt: 500,
                  },
                ],
              }),
              { status: 200 },
            ),
        )
        .mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                rev: 3,
                hasMore: false,
                items: [
                  {
                    itemId: "REMOTE",
                    value: "REMOTE",
                    position: 0,
                    rev: 1,
                    deletedAt: null,
                  },
                  {
                    itemId: "DELETED",
                    value: "DELETED",
                    position: 1,
                    rev: 2,
                    deletedAt: 500,
                  },
                  {
                    itemId: "LOCAL-NEW",
                    value: "LOCAL-NEW",
                    position: 1,
                    rev: 3,
                    deletedAt: null,
                  },
                ],
              }),
              { status: 200 },
            ),
        );
      pullCourseItems.mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              rev: 3,
              items: [],
              hasMore: false,
            }),
            { status: 200 },
          ),
      );
      pushCourseItems.mockImplementationOnce(async () => {
        expect(pullCourseItems.mock.calls).toHaveLength(1);
        return new Response(
          JSON.stringify({ rev: 3, items: [], hasMore: false }),
          {
            status: 200,
          },
        );
      });

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("course_favourites", [], (local, remote) => [
          ...new Set([...local, ...remote]),
        ]),
      );
      await waitForResult(
        rendered.getResult,
        (result) =>
          result?.[2] === true &&
          JSON.stringify(result[0]) === JSON.stringify(["REMOTE", "LOCAL-NEW"]),
      );
      expect(pullCourseItems.mock.calls[0]?.[0]).toMatchObject({
        param: { key: "course_favourites" },
      });
      expect(pushCourseItems.mock.calls[0]?.[0]).toMatchObject({
        param: { key: "course_favourites" },
        json: {
          baseRev: 0,
          operations: [
            {
              type: "put",
              itemId: "LOCAL-NEW",
              value: "LOCAL-NEW",
              position: 1,
            },
          ],
        },
      });
      await cleanupSyncedStorage(rendered);
    });

    test("first custom timetable sync pulls first and pushes only missing IDs", async () => {
      itemSyncEnabled = true;
      const serverItem = {
        id: "server",
        title: "Server version",
        color: "#123456",
        slots: [{ day: 0, start: "09:00", end: "10:00" }],
      };
      const localItem = {
        id: "local",
        title: "Local",
        color: "#654321",
        slots: [{ day: 1, start: "10:00", end: "11:00" }],
      };
      const deletedItem = {
        id: "deleted",
        title: "Deleted",
        color: "#222222",
        slots: [{ day: 2, start: "11:00", end: "12:00" }],
      };
      setupSignedInStorage("timetable_custom_items", {
        value: {
          "11410": [
            { ...serverItem, title: "Local edit" },
            localItem,
            deletedItem,
          ],
        },
        lastModified: 100,
        updatedAt: 100,
        deviceId: "device-a",
      });
      const customId = (id: string) => JSON.stringify(["11410", id]);
      pullCourseItems
        .mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                rev: 2,
                hasMore: false,
                items: [
                  {
                    itemId: customId("server"),
                    value: serverItem,
                    position: 0,
                    rev: 1,
                    deletedAt: null,
                  },
                  {
                    itemId: customId("deleted"),
                    value: deletedItem,
                    position: 1,
                    rev: 2,
                    deletedAt: 500,
                  },
                ],
              }),
              { status: 200 },
            ),
        )
        .mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                rev: 3,
                hasMore: false,
                items: [
                  {
                    itemId: customId("server"),
                    value: serverItem,
                    position: 0,
                    rev: 1,
                    deletedAt: null,
                  },
                  {
                    itemId: customId("deleted"),
                    value: deletedItem,
                    position: 1,
                    rev: 2,
                    deletedAt: 500,
                  },
                  {
                    itemId: customId("local"),
                    value: localItem,
                    position: 1,
                    rev: 3,
                    deletedAt: null,
                  },
                ],
              }),
              { status: 200 },
            ),
        );
      pullCourseItems.mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              rev: 3,
              items: [],
              hasMore: false,
            }),
            { status: 200 },
          ),
      );
      pushCourseItems.mockImplementationOnce(async () => {
        expect(pullCourseItems.mock.calls).toHaveLength(1);
        return new Response(
          JSON.stringify({ rev: 3, items: [], hasMore: false }),
          {
            status: 200,
          },
        );
      });

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("timetable_custom_items", {}, (local, remote) => ({
          ...remote,
          ...local,
        })),
      );
      await waitForResult(
        rendered.getResult,
        (result) =>
          result?.[2] === true &&
          (result[0] as Record<string, unknown[]>)?.["11410"]?.length === 2,
      );
      expect(rendered.getResult()?.[0]).toEqual({
        "11410": [serverItem, localItem],
      });
      expect(pullCourseItems.mock.calls[0]?.[0]).toMatchObject({
        param: { key: "timetable_custom_items" },
      });
      expect(pushCourseItems.mock.calls[0]?.[0]).toMatchObject({
        param: { key: "timetable_custom_items" },
        json: {
          baseRev: 0,
          operations: [
            {
              type: "put",
              itemId: customId("local"),
              value: localItem,
              position: 1,
            },
          ],
        },
      });
      await cleanupSyncedStorage(rendered);
    });
  }

  test("upgrades a raw anonymous favourites record without deleting it", async () => {
    setupDom();
    authState.isAuthenticated = false;
    authState.user = undefined;
    const legacyFavourites = ["COURSE-A", "COURSE-B"];
    window.localStorage.setItem(
      "course_favourites",
      JSON.stringify(legacyFavourites),
    );

    const rendered = await renderSyncedStorage(() =>
      useSyncedStorage("course_favourites", [], mergeStringArray),
    );
    await waitForResult(
      rendered.getResult,
      (result) => (result?.[0] as string[] | undefined)?.length === 2,
    );

    expect(rendered.getResult()?.[0]).toEqual(legacyFavourites);
    expect(window.localStorage.getItem("course_favourites")).toBe(
      JSON.stringify(legacyFavourites),
    );

    await cleanupSyncedStorage(rendered);
  });

  type LegacyRecord<T> = T | { value: T; lastModified: number };
  const unwrapLegacyRecord = <T,>(record: LegacyRecord<T>): T =>
    typeof record === "object" && record !== null && "value" in record
      ? record.value
      : record;
  const legacyUpgradeFixtures: {
    label: string;
    records: {
      courses: LegacyRecord<Record<string, string[]>>;
      course_favourites: LegacyRecord<string[]>;
      course_color_map: LegacyRecord<Record<string, string>>;
    };
  }[] = [
    {
      label: "raw values",
      records: {
        courses: { "11410": ["RAW-COURSE"] },
        course_favourites: ["RAW-FAVOURITE"],
        course_color_map: { "RAW-COURSE": "#123456" },
      },
    },
    {
      label: "value and lastModified wrappers",
      records: {
        courses: {
          value: { "11410": ["WRAPPED-COURSE"] },
          lastModified: 123,
        },
        course_favourites: {
          value: ["WRAPPED-FAVOURITE"],
          lastModified: 124,
        },
        course_color_map: {
          value: { "WRAPPED-COURSE": "#654321" },
          lastModified: 125,
        },
      },
    },
  ];

  for (const protocol of protocolModes) {
    test.each(legacyUpgradeFixtures)(
      `upgrades all pre-September $label records to anonymous scoped keys (${protocol.label})`,
      async ({ records }) => {
        itemSyncEnabled = protocol.itemSync;
        setupDom();
        authState.isAuthenticated = false;
        authState.user = undefined;

        const expected = {
          courses: unwrapLegacyRecord(records.courses),
          course_favourites: unwrapLegacyRecord(records.course_favourites),
          course_color_map: unwrapLegacyRecord(records.course_color_map),
        };
        for (const key of [
          "courses",
          "course_favourites",
          "course_color_map",
        ] as const) {
          const legacyValue = records[key];
          window.localStorage.setItem(key, JSON.stringify(legacyValue));

          const defaultValue = key === "course_favourites" ? [] : {};
          const rendered = await renderSyncedStorage(() =>
            useSyncedStorage(key, defaultValue),
          );
          await waitForResult(
            rendered.getResult,
            (result) =>
              JSON.stringify(result?.[0]) === JSON.stringify(expected[key]),
          );

          expect(rendered.getResult()?.[0]).toEqual(expected[key]);
          expect(window.localStorage.getItem(key)).toBe(
            JSON.stringify(legacyValue),
          );
          expect(
            JSON.parse(window.localStorage.getItem(getSyncedStorageKey(key))!),
          ).toMatchObject({ value: expected[key] });

          authState.isAuthenticated = true;
          authState.user = user;
          await rendered.rerender();
          expect(
            window.localStorage.getItem(
              getSyncedStorageKey(key, user.profile.sub),
            ),
          ).toBeNull();
          expect(
            window.localStorage.getItem(getSyncedStorageKey(key)),
          ).not.toBeNull();

          await cleanupSyncedStorage(rendered);
          window.localStorage.removeItem(key);
          window.localStorage.removeItem(getSyncedStorageKey(key));
          authState.isAuthenticated = false;
          authState.user = undefined;
        }
      },
    );
  }

  test("does not adopt a raw record while signed in, but retains it for recovery", async () => {
    setupDom();
    const legacyCourses = { "11410": ["LEGACY-COURSE"] };
    window.localStorage.setItem("courses", JSON.stringify(legacyCourses));

    const rendered = await renderSyncedStorage(() =>
      useSyncedStorage("courses", {}, mergeCourseStorage),
    );
    await waitForResult(rendered.getResult);

    expect(rendered.getResult()?.[0]).toEqual({});
    expect(window.localStorage.getItem("courses")).toBe(
      JSON.stringify(legacyCourses),
    );
    expect(
      window.localStorage.getItem(
        getSyncedStorageKey("courses", user.profile.sub),
      ),
    ).toBeNull();

    await cleanupSyncedStorage(rendered);
  });

  test("does not adopt a raw favourites record while signed in", async () => {
    setupDom();
    const legacyFavourites = ["LEGACY-COURSE"];
    window.localStorage.setItem(
      "course_favourites",
      JSON.stringify(legacyFavourites),
    );

    const rendered = await renderSyncedStorage(() =>
      useSyncedStorage("course_favourites", [], mergeStringArray),
    );
    await waitForResult(rendered.getResult);

    expect(rendered.getResult()?.[0]).toEqual([]);
    expect(window.localStorage.getItem("course_favourites")).toBe(
      JSON.stringify(legacyFavourites),
    );
    expect(
      window.localStorage.getItem(
        getSyncedStorageKey("course_favourites", user.profile.sub),
      ),
    ).toBeNull();

    await cleanupSyncedStorage(rendered);
  });

  testInBothProtocols(
    "returns the same account data after sign-out and sign-in on one device",
    async (itemProtocol) => {
      setupDom();
      window.localStorage.setItem("nthumods_device_id", "device-a");
      const storageKey = getSyncedStorageKey("courses", user.profile.sub);
      const local = {
        value: { "11410": ["ACCOUNT-COURSE"] },
        lastModified: 100,
        updatedAt: 100,
        deviceId: "device-a",
      };
      window.localStorage.setItem(storageKey, JSON.stringify(local));
      if (itemProtocol) {
        fakeItemServer.seedValue("courses", local.value);
      } else {
        get.mockImplementationOnce(
          async () =>
            new Response(JSON.stringify({ error: "Not found" }), {
              status: 404,
            }),
        );
      }

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("courses", {}, mergeCourseStorage),
      );
      await waitForResult(
        rendered.getResult,
        (result) =>
          JSON.stringify(result?.[0]) ===
          JSON.stringify({ "11410": ["ACCOUNT-COURSE"] }),
      );

      authState.isAuthenticated = false;
      authState.user = undefined;
      await rendered.rerender();
      await waitForResult(
        rendered.getResult,
        (result) =>
          JSON.stringify(result?.[0]) ===
          JSON.stringify({ "11410": ["ACCOUNT-COURSE"] }),
      );

      authState.isAuthenticated = true;
      authState.user = user;
      user.expires_at = 2;
      if (!itemProtocol) {
        get.mockImplementationOnce(
          async () =>
            new Response(JSON.stringify({ error: "Not found" }), {
              status: 404,
            }),
        );
      }
      await rendered.rerender();
      await waitForResult(
        rendered.getResult,
        (result) =>
          JSON.stringify(result?.[0]) ===
          JSON.stringify({ "11410": ["ACCOUNT-COURSE"] }),
      );

      expect(
        JSON.parse(window.localStorage.getItem(storageKey)!),
      ).toMatchObject(local);
      if (itemProtocol) expect(pullCourseItems).toHaveBeenCalled();
      await cleanupSyncedStorage(rendered);
    },
  );

  test("writes only distinct non-empty course backups and restores by listed index", () => {
    setupDom();
    const namespace = "nthumods-storage-anonymous";
    const values = [
      { "11410": ["COURSE-C"] },
      { "11410": ["COURSE-B"] },
      { "11410": ["COURSE-A"] },
      { "11410": ["COURSE-OLD"] },
    ];

    saveCourseBackup(namespace, values[0]);
    saveCourseBackup(namespace, values[0]);
    saveCourseBackup(namespace, values[1]);
    saveCourseBackup(namespace, values[2]);
    saveCourseBackup(namespace, values[3]);

    const backups = listCourseBackups(namespace);
    expect(backups).toHaveLength(3);
    expect(backups.map((backup) => backup.value)).toEqual([
      values[3],
      values[2],
      values[1],
    ]);
    expect(restoreCourseBackup<(typeof values)[number]>(namespace, 0)).toEqual(
      values[3],
    );
    expect(restoreCourseBackup(namespace, 3)).toBeUndefined();
    expect(
      window.localStorage.getItem(getCourseBackupKey(namespace)),
    ).toBeTruthy();
  });

  test("removes older backups with the same serialized value", () => {
    setupDom();
    const namespace = "nthumods-storage-anonymous";
    const first = { "11410": ["COURSE-A"] };
    const second = { "11410": ["COURSE-B"] };

    saveCourseBackup(namespace, first);
    saveCourseBackup(namespace, second);
    saveCourseBackup(namespace, first);

    expect(listCourseBackups(namespace).map((backup) => backup.value)).toEqual([
      first,
      second,
    ]);
  });

  test("deduplicates course backups with reordered semester keys", () => {
    setupDom();
    const namespace = "nthumods-storage-reordered";
    const firestoreValue = {
      "11410": ["COURSE-A"],
      "11510": ["COURSE-B"],
    };
    const postgresValue = {
      "11510": ["COURSE-B"],
      "11410": ["COURSE-A"],
    };

    saveCourseBackup(namespace, firestoreValue);
    saveCourseBackup(namespace, postgresValue);

    expect(listCourseBackups(namespace).map((backup) => backup.value)).toEqual([
      postgresValue,
    ]);
  });

  test("prunes oldest backups to keep the rolling array within 32 KB", () => {
    setupDom();
    const namespace = "nthumods-storage-anonymous";
    const makeValue = (character: string) => ({
      "11410": [character.repeat(12 * 1024)],
    });
    const first = makeValue("a");
    const second = makeValue("b");
    const third = makeValue("c");

    saveCourseBackup(namespace, first);
    saveCourseBackup(namespace, second);
    saveCourseBackup(namespace, third);

    expect(listCourseBackups(namespace).map((backup) => backup.value)).toEqual([
      third,
      second,
    ]);

    const oversizedNamespace = "nthumods-storage-oversized";
    saveCourseBackup(oversizedNamespace, {
      "11410": ["x".repeat(33 * 1024)],
    });
    expect(listCourseBackups(oversizedNamespace)).toEqual([]);
  });

  test("skips empty and over-sized course backups", () => {
    setupDom();
    const namespace = "nthumods-storage-anonymous";

    saveCourseBackup(namespace, {});
    expect(listCourseBackups(namespace)).toEqual([]);

    saveCourseBackup(namespace, { "11410": ["x".repeat(210 * 1024)] });
    expect(listCourseBackups(namespace)).toEqual([]);
  });

  testInBothProtocols(
    "keeps local courses render-ready after a persistent 401 without publishing",
    async (itemProtocol) => {
      setupDom();
      window.localStorage.setItem("nthumods_device_id", "device-a");
      window.localStorage.setItem(
        getSyncedStorageKey("courses", user.profile.sub),
        JSON.stringify({
          value: { "11410": ["LOCAL-COURSE"] },
          lastModified: 100,
          updatedAt: 100,
          deviceId: "device-a",
        }),
      );

      if (itemProtocol) {
        pullCourseItems.mockImplementation(
          async () =>
            new Response(JSON.stringify({ error: "unauthorized" }), {
              status: 401,
            }),
        );
      } else {
        get.mockImplementation(
          async () =>
            new Response(JSON.stringify({ error: "unauthorized" }), {
              status: 401,
            }),
        );
      }
      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("courses", {}, mergeCourseStorage),
      );
      await waitForResult(rendered.getResult);
      const result = rendered.getResult();

      expect(result?.[0]).toEqual({ "11410": ["LOCAL-COURSE"] });
      expect([result?.[2], result?.[3]]).toEqual([true, true]);
      expect(itemProtocol ? pullCourseItems : get).toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
      expect(pushCourseItems).not.toHaveBeenCalled();

      await cleanupSyncedStorage(rendered);
    },
  );

  testInBothProtocols(
    "treats a successful pull after a later read error as initial again",
    async (itemProtocol) => {
      setupDom();
      window.localStorage.setItem("nthumods_device_id", "device-a");
      window.localStorage.setItem(
        getSyncedStorageKey("courses", user.profile.sub),
        JSON.stringify({
          value: { "11410": ["LOCAL-COURSE"] },
          lastModified: 100,
          updatedAt: 100,
          deviceId: "device-a",
        }),
      );
      if (itemProtocol) {
        fakeItemServer.seedValue("courses", {
          "11410": ["FIRST-REMOTE-COURSE"],
        });
      } else {
        get.mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                value: { "11410": ["FIRST-REMOTE-COURSE"] },
                lastModified: 200,
                updatedAt: 200,
                deviceId: "device-b",
              }),
              { status: 200 },
            ),
        );
      }

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("courses", {}, mergeCourseStorage),
      );
      await waitForResult(
        rendered.getResult,
        (result) =>
          (result?.[0] as Record<string, string[]> | undefined)?.[
            "11410"
          ]?.includes("FIRST-REMOTE-COURSE") ?? false,
      );

      if (itemProtocol) {
        pullCourseItems.mockImplementationOnce(
          async () =>
            new Response(JSON.stringify({ error: "failed" }), { status: 503 }),
        );
        await act(async () => {
          window.dispatchEvent(new window.Event("focus"));
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      } else {
        get.mockImplementationOnce(
          async () =>
            new Response(JSON.stringify({ error: "failed" }), { status: 503 }),
        );
        await act(async () => {
          await rendered.queryClient.refetchQueries({ queryKey: ["kv"] });
        });
      }
      await waitForResult(rendered.getResult, (result) => result?.[3] === true);
      expect(rendered.getResult()?.[2]).toBe(true);

      if (itemProtocol) {
        fakeItemServer.seedValue("courses", {
          "11510": ["RECOVERED-REMOTE-COURSE"],
        });
        await act(async () => {
          window.dispatchEvent(new window.Event("focus"));
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      } else {
        get.mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                value: { "11510": ["RECOVERED-REMOTE-COURSE"] },
                lastModified: 300,
                updatedAt: 300,
                deviceId: "device-c",
              }),
              { status: 200 },
            ),
        );
        await act(async () => {
          await rendered.queryClient.refetchQueries({ queryKey: ["kv"] });
        });
      }
      await waitForResult(
        rendered.getResult,
        (result) =>
          (result?.[0] as Record<string, string[]> | undefined)?.[
            "11510"
          ]?.includes("RECOVERED-REMOTE-COURSE") ?? false,
      );

      expect(rendered.getResult()?.[0]).toEqual({
        "11410": itemProtocol
          ? ["FIRST-REMOTE-COURSE", "LOCAL-COURSE"]
          : ["LOCAL-COURSE", "FIRST-REMOTE-COURSE"],
        "11510": ["RECOVERED-REMOTE-COURSE"],
      });

      await cleanupSyncedStorage(rendered);
    },
  );

  testInBothProtocols(
    "keeps the initial merge after a failed first GET",
    async (itemProtocol) => {
      setupDom();
      const local = {
        value: { "11410": ["A"] },
        lastModified: 100,
        updatedAt: 100,
        deviceId: "device-a",
      };
      const remote = {
        value: { "11410": ["B"] },
        lastModified: 200,
        updatedAt: 200,
        deviceId: "device-b",
      };
      window.localStorage.setItem("nthumods_device_id", "device-a");
      window.localStorage.setItem(
        getSyncedStorageKey("courses", user.profile.sub),
        JSON.stringify(local),
      );
      if (itemProtocol) {
        pullCourseItems.mockImplementationOnce(
          async () =>
            new Response(JSON.stringify({ error: "unavailable" }), {
              status: 503,
            }),
        );
      }

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("courses", {}, mergeCourseStorage),
      );
      await waitForResult(rendered.getResult);

      const expected = reconcileSyncedData({
        local,
        remote,
        mergeData: mergeCourseStorage,
        initial: true,
        deviceId: "device-a",
      }).data.value;
      if (itemProtocol) {
        fakeItemServer.seedValue("courses", remote.value);
        await act(async () => {
          window.dispatchEvent(new window.Event("focus"));
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      } else {
        get.mockImplementationOnce(
          async () => new Response(JSON.stringify(remote), { status: 200 }),
        );
        await act(async () => {
          await rendered.queryClient.refetchQueries({ queryKey: ["kv"] });
        });
      }
      await waitForResult(
        rendered.getResult,
        (nextResult) =>
          JSON.stringify(nextResult?.[0]) === JSON.stringify(expected),
      );

      expect(rendered.getResult()?.[0]).toEqual(expected);
      if (itemProtocol) {
        expect(rendered.getResult()?.[0]).toEqual({
          "11410": ["A", "B"],
        });
        expect(pushCourseItems.mock.calls[0]?.[0]).toMatchObject({
          json: {
            baseRev: 0,
            operations: [{ type: "put", itemId: courseItemId("11410", "A") }],
          },
        });
      }

      await cleanupSyncedStorage(rendered);
    },
  );

  testInBothProtocols(
    "device B clears stale local courses after device A cleared them",
    async (itemProtocol) => {
      setupDom();
      window.localStorage.setItem("nthumods_device_id", "device-a");
      const storageKey = getSyncedStorageKey("courses", user.profile.sub);
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          value: { "11410": ["LOCAL-COURSE"] },
          lastModified: 100,
          updatedAt: 100,
          deviceId: "device-a",
        }),
      );
      if (itemProtocol) {
        const revision = fakeItemServer.seedValue("courses", {
          "11410": ["LOCAL-COURSE"],
        });
        expect(revision).toBe(1);
      } else {
        get.mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                value: {},
                lastModified: 200,
                updatedAt: 200,
                deviceId: "device-a",
              }),
              { status: 200 },
            ),
        );
      }

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("courses", {}, mergeCourseStorage),
      );
      if (itemProtocol) {
        await waitForResult(
          rendered.getResult,
          (result) =>
            result?.[2] === true &&
            JSON.stringify(result[0]) ===
              JSON.stringify({ "11410": ["LOCAL-COURSE"] }),
        );
        const firstDeviceUpdate = rendered.getResult()?.[1] as (
          value: Record<string, string[]>,
        ) => void;
        await act(async () => {
          firstDeviceUpdate({});
        });
        await waitForResult(
          rendered.getResult,
          () =>
            pushCourseItems.mock.calls.length === 1 &&
            fakeItemServer
              .changes("courses")
              .some((change) => change.deletedAt !== null),
        );
        expect(pushCourseItems.mock.calls[0]?.[0]).toMatchObject({
          json: {
            baseRev: 1,
            operations: [
              { type: "delete", itemId: courseItemId("11410", "LOCAL-COURSE") },
            ],
          },
        });
        await cleanupSyncedStorage(rendered);

        window.localStorage.setItem("nthumods_device_id", "device-b");
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({
            value: { "11410": ["LOCAL-COURSE"] },
            lastModified: 100,
            updatedAt: 100,
            deviceId: "device-b",
          }),
        );
        window.localStorage.setItem(
          `${storageKey}__items-v1`,
          JSON.stringify({
            lastRev: 1,
            baseValue: { "11410": ["LOCAL-COURSE"] },
          }),
        );

        const deviceB = await renderSyncedStorage(() =>
          useSyncedStorage("courses", {}, mergeCourseStorage),
        );
        await waitForResult(
          deviceB.getResult,
          (result) => JSON.stringify(result?.[0]) === JSON.stringify({}),
        );
        expect(deviceB.getResult()?.[0]).toEqual({});
        expect(
          JSON.parse(window.localStorage.getItem(storageKey) ?? "{}"),
        ).toMatchObject({ value: {} });
        expect(pushCourseItems).toHaveBeenCalledTimes(1);
        expect(
          fakeItemServer.changes("courses").at(-1)?.deletedAt,
        ).not.toBeNull();
        await cleanupSyncedStorage(deviceB);
      } else {
        await waitForResult(
          rendered.getResult,
          (result) => JSON.stringify(result?.[0]) === JSON.stringify({}),
        );
        expect(rendered.getResult()?.[0]).toEqual({});
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
        });
        expect(post).not.toHaveBeenCalled();
        expect(
          JSON.parse(
            window.localStorage.getItem(getSyncedStorageBackupKey(storageKey))!,
          ),
        ).toMatchObject({ value: { "11410": ["LOCAL-COURSE"] } });
        await cleanupSyncedStorage(rendered);
      }
    },
  );

  testInBothProtocols(
    "clears local favourites when the remote clear is newer",
    async (itemProtocol) => {
      setupDom();
      window.localStorage.setItem("nthumods_device_id", "device-a");
      window.localStorage.setItem(
        getSyncedStorageKey("course_favourites", user.profile.sub),
        JSON.stringify({
          value: ["LOCAL-FAVOURITE"],
          lastModified: 100,
          updatedAt: 100,
          deviceId: "device-a",
        }),
      );
      if (itemProtocol) {
        fakeItemServer.seed(
          "course_favourites",
          "LOCAL-FAVOURITE",
          "LOCAL-FAVOURITE",
          0,
        );
        fakeItemServer.seed(
          "course_favourites",
          "LOCAL-FAVOURITE",
          "LOCAL-FAVOURITE",
          0,
          Date.now(),
        );
        window.localStorage.setItem(
          `${getSyncedStorageKey("course_favourites", user.profile.sub)}__items-v1`,
          JSON.stringify({ lastRev: 1, baseValue: ["LOCAL-FAVOURITE"] }),
        );
      } else {
        get.mockImplementationOnce(
          async () =>
            new Response(
              JSON.stringify({
                value: [],
                lastModified: 200,
                updatedAt: 200,
                deviceId: "device-b",
              }),
              { status: 200 },
            ),
        );
      }

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("course_favourites", [], mergeStringArray),
      );
      await waitForResult(
        rendered.getResult,
        (result) => JSON.stringify(result?.[0]) === JSON.stringify([]),
      );
      expect(rendered.getResult()?.[0]).toEqual([]);
      if (itemProtocol) {
        expect(
          JSON.parse(
            window.localStorage.getItem(
              getSyncedStorageKey("course_favourites", user.profile.sub),
            ) ?? "{}",
          ),
        ).toMatchObject({ value: [] });
        expect(pushCourseItems).not.toHaveBeenCalled();
        expect(
          fakeItemServer.changes("course_favourites").at(-1),
        ).toMatchObject({
          itemId: "LOCAL-FAVOURITE",
          deletedAt: expect.any(Number),
        });
      } else {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
        });
        expect(post).not.toHaveBeenCalled();
        expect(
          JSON.parse(
            window.localStorage.getItem(
              getSyncedStorageBackupKey(
                getSyncedStorageKey("course_favourites", user.profile.sub),
              ),
            )!,
          ),
        ).toMatchObject({ value: ["LOCAL-FAVOURITE"] });
      }

      await cleanupSyncedStorage(rendered);
    },
  );

  testInBothProtocols(
    "uploads a signed-in edit to the account record",
    async (itemProtocol) => {
      setupDom();
      window.localStorage.setItem("nthumods_device_id", "device-a");
      const accountStorageKey = getSyncedStorageKey(
        "courses",
        user.profile.sub,
      );
      window.localStorage.setItem(
        accountStorageKey,
        JSON.stringify({
          value: {},
          lastModified: -1,
          updatedAt: -1,
          deviceId: "device-a",
        }),
      );
      window.localStorage.setItem(
        "courses",
        JSON.stringify({
          value: { "11410": ["LEGACY-COURSE"] },
          lastModified: 100,
        }),
      );
      window.localStorage.setItem(
        getSyncedStorageKey("courses"),
        JSON.stringify({
          value: { "11410": ["ANONYMOUS-COURSE"] },
          lastModified: 100,
          updatedAt: 100,
          deviceId: "device-a",
        }),
      );
      if (!itemProtocol) {
        get.mockImplementationOnce(
          async () =>
            new Response(JSON.stringify({ error: "Not found" }), {
              status: 404,
            }),
        );
      }

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("courses", {}, mergeCourseStorage),
      );
      await waitForResult(rendered.getResult);

      expect(rendered.getResult()?.[0]).toEqual({});
      const updateData = rendered.getResult()?.[1] as (
        value: Record<string, string[]>,
      ) => void;
      await act(async () => {
        updateData({ "11410": ["ACCOUNT-COURSE"] });
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      if (itemProtocol) {
        await waitForResult(
          rendered.getResult,
          () => pushCourseItems.mock.calls.length === 1,
        );
      }
      const storedAccountData = JSON.parse(
        window.localStorage.getItem(accountStorageKey)!,
      );
      expect(storedAccountData).toMatchObject({
        value: { "11410": ["ACCOUNT-COURSE"] },
      });
      expect(storedAccountData.updatedAt).toBeGreaterThan(-1);
      expect(
        listCourseBackups(getSyncedStorageNamespace(user.profile.sub))[0]
          ?.value,
      ).toEqual({ "11410": ["ACCOUNT-COURSE"] });
      if (itemProtocol) {
        expect(pushCourseItems.mock.calls[0]?.[0]).toMatchObject({
          param: { key: "courses" },
          json: {
            baseRev: 0,
            operations: [
              {
                type: "put",
                itemId: courseItemId("11410", "ACCOUNT-COURSE"),
              },
            ],
          },
        });
        expect(post).not.toHaveBeenCalled();
      } else {
        expect(post).toHaveBeenCalledWith(
          expect.objectContaining({ param: { key: "courses" } }),
          expect.anything(),
        );
      }

      await cleanupSyncedStorage(rendered);
    },
  );

  test("does not upload the same version again after a successful refetch", async () => {
    const local = {
      value: { source: "local" },
      lastModified: 100,
      updatedAt: 100,
      deviceId: "device-a",
    };
    const remote = {
      value: { source: "remote" },
      lastModified: 90,
      updatedAt: 90,
      deviceId: "device-b",
    };
    const refetchedRemote = {
      ...remote,
      value: { source: "remote-refetched" },
    };
    setupSignedInStorage("timetable_theme", local);
    get.mockImplementationOnce(
      async () => new Response(JSON.stringify(remote), { status: 200 }),
    );
    get.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify(refetchedRemote), { status: 200 }),
    );

    const rendered = await renderSyncedStorage(() =>
      useSyncedStorage("timetable_theme", { source: "default" }),
    );
    await waitForResult(rendered.getResult, () => post.mock.calls.length === 1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

    await act(async () => {
      await rendered.queryClient.refetchQueries({ queryKey: ["kv"] });
    });
    await waitForResult(rendered.getResult, () => get.mock.calls.length === 2);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

    expect(post).toHaveBeenCalledTimes(1);
    await cleanupSyncedStorage(rendered);
  });

  test("keeps upload failure separate from the legacy remote-read sync error", async () => {
    setupSignedInStorage("timetable_theme", {
      value: { source: "local" },
      lastModified: -1,
      updatedAt: -1,
      deviceId: "device-a",
    });
    const rendered = await renderAfterUploadFailure(
      new Response(JSON.stringify({ error: "missing" }), { status: 404 }),
    );

    expect(rendered.getResult()?.[3]).toBe(false);
    expect(rendered.getResult()?.[4]).toMatchObject({
      uploading: false,
      uploadFailed: true,
    });
    await cleanupSyncedStorage(rendered);
  });

  test("clears upload failure after a later remote reconciliation succeeds", async () => {
    const firstRemote = {
      value: { source: "first-remote" },
      lastModified: 100,
      updatedAt: 100,
      deviceId: "device-b",
    };
    const recoveredRemote = {
      value: { source: "recovered-remote" },
      lastModified: 200,
      updatedAt: 200,
      deviceId: "device-c",
    };
    setupSignedInStorage("timetable_theme", firstRemote);
    const rendered = await renderAfterUploadFailure(
      new Response(JSON.stringify(firstRemote), { status: 200 }),
    );

    get.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify(recoveredRemote), { status: 200 }),
    );
    await act(async () => {
      await rendered.queryClient.refetchQueries({ queryKey: ["kv"] });
    });
    await waitForResult(
      rendered.getResult,
      (result) =>
        JSON.stringify(result?.[0]) === JSON.stringify(recoveredRemote.value),
    );

    expect(rendered.getResult()?.[3]).toBe(false);
    expect(rendered.getResult()?.[4]?.uploadFailed).toBe(false);
    await cleanupSyncedStorage(rendered);
  });

  testInBothProtocols(
    "does not timestamp a successful hydrated cache before this page reads the network",
    async (itemProtocol) => {
      const snapshot = {
        value: { "11410": ["CACHED-COURSE"] },
        lastModified: 100,
        updatedAt: 100,
        deviceId: "device-a",
      };
      setupSignedInStorage("courses", snapshot);
      let resolvePull: ((response: Response) => void) | undefined;
      if (itemProtocol) {
        fakeItemServer.seedValue("courses", snapshot.value);
        pullCourseItems.mockImplementationOnce(
          () =>
            new Promise<Response>((resolve) => {
              resolvePull = resolve;
            }),
        );
      } else {
        get.mockImplementationOnce(
          async () => new Response(JSON.stringify(snapshot), { status: 200 }),
        );
      }

      const rendered = await renderSyncedStorage(
        () => useSyncedStorage("courses", {}, mergeCourseStorage),
        { initialQueryData: snapshot, staleTime: Infinity },
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

      expect(itemProtocol ? pullCourseItems : get).toHaveBeenCalledTimes(
        itemProtocol ? 1 : 0,
      );
      expect(rendered.getResult()?.[4]?.lastSyncedAt).toBeNull();
      if (itemProtocol) {
        expect(resolvePull).toBeDefined();
        resolvePull!(
          new Response(
            JSON.stringify({
              rev: 1,
              items: fakeItemServer.changes("courses"),
              hasMore: false,
            }),
            { status: 200 },
          ),
        );
        await waitForResult(rendered.getResult);
        expect(rendered.getResult()?.[4]?.lastSyncedAt).not.toBeNull();
      }
      await cleanupSyncedStorage(rendered);
    },
  );

  testInBothProtocols(
    "does not write on an idle load with an unchanged remote snapshot",
    async (itemProtocol) => {
      const snapshot = {
        value: { "11410": ["UNCHANGED-COURSE"] },
        lastModified: 100,
        updatedAt: 100,
        deviceId: "device-a",
      };
      setupSignedInStorage("courses", snapshot);
      if (itemProtocol) {
        fakeItemServer.seedValue("courses", snapshot.value);
      } else {
        get.mockImplementationOnce(
          async () => new Response(JSON.stringify(snapshot), { status: 200 }),
        );
      }

      const rendered = await renderSyncedStorage(() =>
        useSyncedStorage("courses", {}, mergeCourseStorage),
      );
      await waitForResult(rendered.getResult);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

      expect(rendered.getResult()?.[0]).toEqual({
        "11410": ["UNCHANGED-COURSE"],
      });
      expect(itemProtocol ? pushCourseItems : post).toHaveBeenCalledTimes(0);
      if (itemProtocol) {
        expect(pullCourseItems).toHaveBeenCalled();
        expect(
          pushCourseItems.mock.calls.some((call) => {
            const request = call[0] as {
              json?: { operations?: unknown[] };
            };
            return (request.json?.operations?.length ?? 0) > 0;
          }),
        ).toBe(false);
      }

      await cleanupSyncedStorage(rendered);
    },
  );

  test("persists the primary before a quota-failing backup", async () => {
    const storageKey = setupSignedInStorage("timetable_theme", {
      value: { theme: "local" },
      lastModified: 100,
      updatedAt: 100,
      deviceId: "device-a",
    });
    const originalStorage = window.localStorage;
    const calls: string[] = [];
    const throwingStorage = {
      get length() {
        return originalStorage.length;
      },
      clear: () => originalStorage.clear(),
      getItem: (key: string) => originalStorage.getItem(key),
      key: (index: number) => originalStorage.key(index),
      removeItem: (key: string) => originalStorage.removeItem(key),
      setItem: (key: string, value: string) => {
        calls.push(key);
        if (key === getSyncedStorageBackupKey(storageKey)) {
          throw new DOMException("quota exceeded", "QuotaExceededError");
        }
        originalStorage.setItem(key, value);
      },
    } as Storage;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: throwingStorage,
    });
    get.mockImplementationOnce(
      async () =>
        new Response(
          JSON.stringify({
            value: { theme: "remote" },
            lastModified: 200,
            updatedAt: 200,
            deviceId: "device-b",
          }),
          { status: 200 },
        ),
    );

    const { default: useSyncedStorage } = await import("./useSyncedStorage");
    const rendered = await renderSyncedStorage(() =>
      useSyncedStorage("timetable_theme", { theme: "default" }),
    );
    await waitForResult(
      rendered.getResult,
      (result) =>
        (result?.[0] as { theme?: string } | undefined)?.theme === "remote",
    );

    expect(rendered.getResult()?.[0]).toEqual({ theme: "remote" });
    expect(JSON.parse(originalStorage.getItem(storageKey)!)).toMatchObject({
      value: { theme: "remote" },
    });
    expect(calls).toEqual([storageKey, getSyncedStorageBackupKey(storageKey)]);

    await cleanupSyncedStorage(rendered);
  });

  test("grades item sync stays idle on an empty default gradebook", async () => {
    itemSyncEnabled = true;
    const emptyGradebook = {
      entries: [],
      semesters: [],
      baseline: { currentGpa: "", completedCredits: "" },
    };
    setupSignedInStorage("grades", {
      value: emptyGradebook,
      lastModified: 100,
      updatedAt: 100,
      deviceId: "device-a",
    });

    const rendered = await renderSyncedStorage(() =>
      useSyncedStorage("grades", emptyGradebook),
    );
    await waitForResult(rendered.getResult);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(rendered.getResult()?.[0]).toEqual(emptyGradebook);
    expect(pullCourseItems).toHaveBeenCalled();
    expect(pushCourseItems).toHaveBeenCalledTimes(0);

    await cleanupSyncedStorage(rendered);
  });

  test("grades item sync pulls first, pushes only local additions, and syncs edits and baseline clears", async () => {
    itemSyncEnabled = true;
    const emptyGradebook = {
      entries: [],
      semesters: [],
      baseline: { currentGpa: "", completedCredits: "" },
    };
    const serverEntry = {
      id: "e-server",
      courseName: "Calculus",
      credits: 3,
      score: 90,
      letterGrade: "A+",
    };
    const deletedEntry = {
      id: "e-deleted",
      courseName: "Dropped",
      credits: 2,
      score: 75,
      letterGrade: "B",
    };
    const localEntry = {
      id: "e-local",
      courseName: "Physics",
      credits: 4,
      score: null,
      letterGrade: "A-",
    };
    const localSemester = {
      id: "s-1",
      name: "113-1",
      gpa: 3.9,
      credits: 18,
      cumulativeGpa: null,
    };

    // Seed server with jsonb-reordered keys plus a deleted tombstone and baseline.
    fakeItemServer.seed(
      "grades",
      JSON.stringify(["entry", "e-server"]),
      {
        courseName: "Calculus",
        credits: 3,
        id: "e-server",
        letterGrade: "A+",
        score: 90,
      },
      0,
    );
    fakeItemServer.seed(
      "grades",
      JSON.stringify(["entry", "e-deleted"]),
      deletedEntry,
      1,
      500,
    );
    fakeItemServer.seed(
      "grades",
      JSON.stringify(["baseline", "currentGpa"]),
      "3.80",
      null,
    );

    setupSignedInStorage("grades", {
      value: {
        entries: [
          { ...serverEntry, courseName: "Stale local title" },
          deletedEntry,
          localEntry,
        ],
        semesters: [localSemester],
        baseline: { currentGpa: "3.50", completedCredits: "45" },
      },
      lastModified: 100,
      updatedAt: 100,
      deviceId: "device-a",
    });

    const rendered = await renderSyncedStorage(() =>
      useSyncedStorage("grades", emptyGradebook),
    );
    await waitForResult(
      rendered.getResult,
      (result) =>
        result?.[2] === true &&
        (result[0] as typeof emptyGradebook)?.entries?.length === 2,
    );

    expect(rendered.getResult()?.[0]).toEqual({
      entries: [serverEntry, localEntry],
      semesters: [localSemester],
      baseline: { currentGpa: "3.80", completedCredits: "45" },
    });
    expect(pushCourseItems).toHaveBeenCalledTimes(1);
    expect(pushCourseItems.mock.calls[0]?.[0]).toMatchObject({
      param: { key: "grades" },
      json: {
        baseRev: 0,
        operations: [
          {
            type: "put",
            itemId: JSON.stringify(["entry", "e-local"]),
            value: localEntry,
            position: 1,
          },
          {
            type: "put",
            itemId: JSON.stringify(["semester", "s-1"]),
            value: localSemester,
            position: 0,
          },
          {
            type: "put",
            itemId: JSON.stringify(["baseline", "completedCredits"]),
            value: "45",
            position: null,
          },
        ],
      },
    });

    // Clear baseline currentGpa and delete the semester; untouched serverEntry (despite
    // jsonb key order) must not be re-pushed.
    const setGradebook = rendered.getResult()?.[1] as (next: unknown) => void;
    await act(async () => {
      setGradebook({
        entries: [serverEntry, localEntry],
        semesters: [],
        baseline: { currentGpa: "", completedCredits: "45" },
      });
    });
    await waitForResult(
      rendered.getResult,
      () => pushCourseItems.mock.calls.length === 2,
    );
    expect(pushCourseItems.mock.calls[1]?.[0]).toMatchObject({
      param: { key: "grades" },
      json: {
        operations: [
          { type: "delete", itemId: JSON.stringify(["semester", "s-1"]) },
          {
            type: "delete",
            itemId: JSON.stringify(["baseline", "currentGpa"]),
          },
        ],
      },
    });

    await cleanupSyncedStorage(rendered);
  });
});
