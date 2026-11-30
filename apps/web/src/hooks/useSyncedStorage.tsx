import { useCallback, useEffect, useRef, useState } from "react";
import { useLocalStorage } from "usehooks-ts";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "react-oidc-context";
import authClient from "@/config/auth";
import { isSyncedStorageItemSyncEnabled } from "./syncedStorageFeatureFlags";
import {
  getSyncedStorageKey,
  getSyncedStorageNamespace,
  hasSyncedMetadata,
  migrateLegacySyncedData,
  nextUpdatedAt,
  normalizeSyncedData,
  reconcileSyncedData,
  applySyncedItemChanges,
  applySyncedItemOperations,
  deriveSyncedItemOperations,
  deriveFirstSyncedItemAdditions,
  type MergeData,
  type SyncedData,
  type ItemSyncKey,
  type SyncedItemChange,
  type SyncedItemOperation,
  valuesEqual,
  saveCourseBackup,
  writeSyncedStorageBackup,
} from "./syncedStorage";

const DEVICE_ID_KEY = "nthumods_device_id";

type ItemSyncData = {
  // null marks a device that has never pulled the item protocol. A stored 0
  // is still a real cursor after completing an empty first sync.
  lastRev: number | null;
  baseValue: unknown;
};

type ItemsPullResponse = {
  rev: number;
  items: SyncedItemChange[];
  hasMore: boolean;
};

const ITEMS_PUSH_BATCH_SIZE = 1_000;
const ITEM_SYNC_KEYS: ItemSyncKey[] = [
  "courses",
  "course_favourites",
  "timetable_custom_items",
  "grades",
];

const randomSuffix = () => {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
};

const getDeviceId = () => {
  if (typeof window === "undefined") return "server";

  const existingDeviceId = window.localStorage.getItem(DEVICE_ID_KEY);
  if (existingDeviceId) return existingDeviceId;

  const deviceId =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${randomSuffix()}`;
  window.localStorage.setItem(DEVICE_ID_KEY, deviceId);
  return deviceId;
};

const useSyncedStorage = <T = unknown,>(
  key: string,
  defaultValue: T,
  mergeData?: MergeData<T>,
): [
  T,
  (newData: T | ((prevData: T) => T)) => void,
  boolean,
  boolean,
  {
    uploading: boolean;
    uploadFailed: boolean;
    lastSyncedAt: number | null;
  },
] => {
  const { user, isAuthenticated } = useAuth();
  const [deviceId] = useState(getDeviceId);
  const userId = user?.profile.sub;
  // Owner: NTHUMods timetable maintainers. Remove by 2026-12-17 after the
  // 2026-12-03 Postgres cutover (see issue #1023); default off for staging.
  const useItemSync =
    ITEM_SYNC_KEYS.includes(key as ItemSyncKey) &&
    isSyncedStorageItemSyncEnabled();
  const storageKey = getSyncedStorageKey(key, userId);
  const storageKeyRef = useRef(storageKey);
  const storageKeyChanged = storageKeyRef.current !== storageKey;
  const [localData, setLocalData] = useLocalStorage<SyncedData<T>>(storageKey, {
    value: defaultValue,
    lastModified: -1,
    updatedAt: -1,
    deviceId,
  });
  const [itemSyncData, setItemSyncData] = useLocalStorage<ItemSyncData>(
    `${storageKey}__items-v1`,
    {
      lastRev: null,
      baseValue: defaultValue,
    },
  );
  const [data, setDataState] = useState<SyncedData<T>>(() =>
    normalizeSyncedData<T>(localData, deviceId),
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadFailed, setUploadFailed] = useState(false);
  const [itemSyncReady, setItemSyncReady] = useState(false);
  const [itemSyncError, setItemSyncError] = useState(false);
  const authSessionKey = user?.expires_at ?? 0;
  const reconciledUserRef = useRef<string>();
  const localFallbackSettledRef = useRef<string>();
  const uploadedVersionRef = useRef<string>();
  const dataRef = useRef(data);
  dataRef.current = data;
  const itemSyncDataRef = useRef(itemSyncData);
  itemSyncDataRef.current = itemSyncData;
  const itemSyncRunningRef = useRef(false);
  const itemSyncRerunRef = useRef(false);
  const itemSyncRef = useRef<(() => Promise<void>) | undefined>(undefined);

  const persistLocalData = useCallback(
    (nextData: SyncedData<T>) => {
      setLocalData(nextData);
      if (key === "courses") {
        saveCourseBackup(getSyncedStorageNamespace(userId), nextData.value);
      }
    },
    [key, setLocalData, userId],
  );

  const {
    data: remoteData,
    dataUpdatedAt,
    isFetchedAfterMount,
    isFetching: isRemoteFetching,
    isPaused: isRemotePaused,
    isSuccess: isRemoteReadSuccessful,
    isError: isRemoteReadError,
    isRefetchError: isRemoteRefetchError,
  } = useQuery<SyncedData<T> | null>({
    queryKey: ["kv", userId ?? "anonymous", authSessionKey, key],
    enabled: Boolean(
      isAuthenticated && userId && user?.access_token && !useItemSync,
    ),
    queryFn: async () => {
      const response = await authClient.api.kv[":key"].$get(
        {
          param: { key },
        },
        {
          headers: {
            Authorization: `Bearer ${user!.access_token}`,
          },
        },
      );

      if (response.status === 404) return null;

      const payload = (await response.json()) as {
        error?: string;
        [field: string]: unknown;
      };
      if (!response.ok || payload.error) {
        const error = new Error(payload.error || "Unknown error") as Error & {
          status?: number;
        };
        error.status = response.status;
        throw error;
      }

      return normalizeSyncedData<T>(payload, deviceId);
    },
    retry: (_failureCount, error) => {
      const status = (error as Error & { status?: unknown }).status;
      return typeof status !== "number" || status >= 500;
    },
  });

  const postData = useCallback(
    async (nextData: SyncedData<T>, merge: boolean) => {
      if (!user || !isAuthenticated) return;

      const response = await authClient.api.kv[":key"].$post(
        {
          param: { key },
          json: {
            value: nextData.value,
            lastModified: nextData.lastModified,
            updatedAt: nextData.updatedAt,
            deviceId: nextData.deviceId,
            merge,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${user.access_token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to sync ${key}: ${response.status}`);
      }
    },
    [isAuthenticated, key, user],
  );

  const runItemSync = useCallback(async () => {
    if (
      !useItemSync ||
      !userId ||
      !user?.access_token ||
      !isAuthenticated ||
      storageKeyChanged ||
      !hasSyncedMetadata(localData)
    ) {
      return;
    }
    if (itemSyncRunningRef.current) {
      itemSyncRerunRef.current = true;
      return;
    }

    itemSyncRunningRef.current = true;
    setUploading(true);
    setUploadFailed(false);
    const startingState = itemSyncDataRef.current;
    const itemKey = key as ItemSyncKey;
    const startingValue = dataRef.current.value;
    const firstSync = typeof startingState.lastRev !== "number";
    const startingRev =
      typeof startingState.lastRev === "number" ? startingState.lastRev : 0;
    const pendingOperations = firstSync
      ? undefined
      : deriveSyncedItemOperations(
          itemKey,
          startingState.baseValue,
          startingValue,
        );
    let firstSyncOperations: SyncedItemOperation[] = [];
    let operationsToPush = pendingOperations ?? [];

    const requestPullPage = async (sinceRev: number) => {
      const response = await authClient.api.kv.items[":key"].pull.$get(
        { param: { key: itemKey }, query: { sinceRev: String(sinceRev) } },
        { headers: { Authorization: `Bearer ${user.access_token}` } },
      );
      const payload = (await response.json()) as ItemsPullResponse & {
        error?: string;
      };
      if (!response.ok || payload.error) {
        throw new Error(
          payload.error || `Failed to pull ${itemKey}: ${response.status}`,
        );
      }
      return payload;
    };

    const pullAll = async (sinceRev: number) => {
      let cursor = sinceRev;
      const items: SyncedItemChange[] = [];
      while (true) {
        const page = await requestPullPage(cursor);
        items.push(...page.items);
        if (page.rev < cursor) {
          throw new Error("Item sync pull revision moved backwards");
        }
        if (!page.hasMore) return { rev: page.rev, items };
        if (page.rev <= cursor) {
          throw new Error("Item sync pull cursor did not advance");
        }
        cursor = page.rev;
      }
    };

    try {
      const initialPull = await pullAll(startingRev);
      firstSyncOperations = firstSync
        ? deriveFirstSyncedItemAdditions(
            itemKey,
            startingValue,
            initialPull.items,
          )
        : [];
      operationsToPush = pendingOperations ?? firstSyncOperations;
      let finalPull = initialPull;
      if (operationsToPush.length > 0) {
        for (
          let offset = 0;
          offset < operationsToPush.length;
          offset += ITEMS_PUSH_BATCH_SIZE
        ) {
          const response = await authClient.api.kv.items[":key"].push.$post(
            {
              param: { key: itemKey },
              json: {
                baseRev: startingRev,
                operations: operationsToPush.slice(
                  offset,
                  offset + ITEMS_PUSH_BATCH_SIZE,
                ),
              },
            },
            { headers: { Authorization: `Bearer ${user.access_token}` } },
          );
          const payload = (await response.json()) as { error?: string };
          if (!response.ok || payload.error) {
            throw new Error(
              payload.error || `Failed to push ${itemKey}: ${response.status}`,
            );
          }
        }
        finalPull = await pullAll(startingRev);
      }

      const serverValue = applySyncedItemChanges(
        itemKey,
        startingState.baseValue,
        finalPull.items,
      );
      const latestValue = dataRef.current.value;
      const laterOperations = deriveSyncedItemOperations(
        itemKey,
        startingValue,
        latestValue,
      );
      const visibleValue =
        laterOperations.length > 0
          ? applySyncedItemOperations(itemKey, serverValue, laterOperations)
          : serverValue;

      if (
        startingState.lastRev !== finalPull.rev ||
        !valuesEqual(startingState.baseValue, serverValue)
      ) {
        const nextItemData = { lastRev: finalPull.rev, baseValue: serverValue };
        itemSyncDataRef.current = nextItemData;
        setItemSyncData(nextItemData);
      }
      if (!valuesEqual(latestValue, visibleValue)) {
        const updatedAt = nextUpdatedAt(dataRef.current.updatedAt);
        const nextData: SyncedData<T> = {
          value: visibleValue as T,
          lastModified: updatedAt,
          updatedAt,
          deviceId,
        };
        dataRef.current = nextData;
        setDataState(nextData);
        persistLocalData(nextData);
      }

      setItemSyncError(false);
      setItemSyncReady(true);
      setLastSyncedAt(Date.now());
      setUploadFailed(false);
    } catch (error) {
      console.error(error);
      setItemSyncError(true);
      setItemSyncReady(true);
      setUploadFailed(operationsToPush.length > 0);
    } finally {
      setUploading(false);
      itemSyncRunningRef.current = false;
      if (itemSyncRerunRef.current) {
        itemSyncRerunRef.current = false;
        queueMicrotask(() => void itemSyncRef.current?.());
      }
    }
  }, [
    deviceId,
    isAuthenticated,
    key,
    localData,
    persistLocalData,
    storageKeyChanged,
    useItemSync,
    user,
    userId,
  ]);
  itemSyncRef.current = runItemSync;

  const upload = useCallback(
    (nextData: SyncedData<T>, merge: boolean) => {
      const version = `${nextData.updatedAt}:${nextData.deviceId}`;
      if (uploadedVersionRef.current === version) return;
      uploadedVersionRef.current = version;
      setUploading(true);
      setUploadFailed(false);

      void postData(nextData, merge)
        .then(() => {
          if (uploadedVersionRef.current !== version) return;
          setUploading(false);
          setUploadFailed(false);
          setLastSyncedAt(Date.now());
        })
        .catch((error: unknown) => {
          if (uploadedVersionRef.current !== version) return;
          uploadedVersionRef.current = undefined;
          setUploading(false);
          setUploadFailed(true);
          console.error(error);
        });
    },
    [postData],
  );

  useEffect(() => {
    if (storageKeyRef.current === storageKey) return;

    // useLocalStorage reloads the new key in its own effect. Until that
    // happens, do not let the previous identity's snapshot participate in
    // reconciliation or uploads.
    storageKeyRef.current = storageKey;
    reconciledUserRef.current = undefined;
    localFallbackSettledRef.current = undefined;
    uploadedVersionRef.current = undefined;
    setLastSyncedAt(null);
    setUploading(false);
    setUploadFailed(false);
    setItemSyncReady(false);
    setItemSyncError(false);
  }, [storageKey]);

  useEffect(() => {
    if (
      !useItemSync &&
      !storageKeyChanged &&
      isRemoteReadSuccessful &&
      isFetchedAfterMount &&
      !isRemoteFetching &&
      !isRemoteReadError &&
      !isRemoteRefetchError &&
      !isRemotePaused
    ) {
      setLastSyncedAt(dataUpdatedAt);
    }
  }, [
    dataUpdatedAt,
    isFetchedAfterMount,
    isRemoteFetching,
    isRemotePaused,
    isRemoteReadError,
    isRemoteReadSuccessful,
    isRemoteRefetchError,
    remoteData,
    storageKeyChanged,
    useItemSync,
  ]);

  useEffect(() => {
    if (userId || storageKeyChanged || typeof window === "undefined") {
      return;
    }

    const migrated = migrateLegacySyncedData<T>(
      window.localStorage.getItem(key),
      window.localStorage.getItem(storageKey),
      deviceId,
    );
    if (!migrated) return;

    // Keep the old unscoped record as a recoverable legacy copy. The new
    // anonymous namespace is the only record read by this hook going forward.
    persistLocalData(migrated);
  }, [deviceId, key, persistLocalData, storageKey, storageKeyChanged, userId]);

  // Upgrade old local records without ever treating this as proof that the remote read succeeded.
  useEffect(() => {
    if (storageKeyChanged) return;

    const normalizedLocalData = normalizeSyncedData<T>(localData, deviceId);
    setDataState(normalizedLocalData);
    if (!hasSyncedMetadata(localData)) {
      persistLocalData(normalizedLocalData);
    }
  }, [deviceId, localData, persistLocalData]);

  useEffect(() => {
    if (useItemSync) return;
    if (storageKeyChanged) return;

    if (!isAuthenticated || !userId) {
      // A logout starts a fresh reconciliation on the next login. Each
      // identity's local data remains in its own namespace.
      reconciledUserRef.current = undefined;
      localFallbackSettledRef.current = undefined;
      uploadedVersionRef.current = undefined;
      setDataState(normalizeSyncedData<T>(localData, deviceId));
      return;
    }

    if (!hasSyncedMetadata(localData)) {
      return;
    }

    const local = normalizeSyncedData<T>(localData, deviceId);

    // A stale/older API can reject a key with 400, and an offline query can be
    // paused indefinitely. Keep the account-scoped local snapshot usable in
    // either case, but do not upload it until a remote read succeeds.
    if (isRemoteReadError || isRemoteRefetchError || isRemotePaused) {
      localFallbackSettledRef.current = userId;
      reconciledUserRef.current = undefined;
      setDataState(local);
      return;
    }

    // Cached data may be present while React Query is fetching the current user's record.
    // It is not safe to persist or overwrite local state until that fetch settles.
    if (isRemoteFetching) return;

    if (!isRemoteReadSuccessful) return;

    const remote = remoteData
      ? normalizeSyncedData<T>(remoteData, deviceId)
      : null;

    const reconciliation = reconcileSyncedData({
      local,
      remote,
      mergeData,
      initial: reconciledUserRef.current !== userId,
      deviceId,
    });
    reconciledUserRef.current = userId;
    localFallbackSettledRef.current = undefined;
    setDataState((current) =>
      valuesEqual(current, reconciliation.data) ? current : reconciliation.data,
    );
    if (reconciliation.persistLocal) {
      persistLocalData(reconciliation.data);
    }
    if (reconciliation.backupLocal) {
      writeSyncedStorageBackup(storageKey, local);
    }
    if (reconciliation.upload) {
      upload(reconciliation.data, reconciliation.upload.merge);
    } else {
      setUploadFailed(false);
    }
  }, [
    authSessionKey,
    deviceId,
    isAuthenticated,
    isRemoteFetching,
    isRemotePaused,
    isRemoteReadError,
    isRemoteRefetchError,
    isRemoteReadSuccessful,
    localData,
    mergeData,
    remoteData,
    persistLocalData,
    storageKeyChanged,
    upload,
    useItemSync,
    userId,
  ]);

  useEffect(() => {
    if (!useItemSync || storageKeyChanged) return;
    void runItemSync();
  }, [
    itemSyncData.baseValue,
    itemSyncData.lastRev,
    runItemSync,
    storageKeyChanged,
    useItemSync,
  ]);

  useEffect(() => {
    if (!useItemSync || storageKeyChanged || typeof window === "undefined") {
      return;
    }
    const syncOnFocus = () => void itemSyncRef.current?.();
    const interval = window.setInterval(syncOnFocus, 30_000);
    window.addEventListener("focus", syncOnFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", syncOnFocus);
    };
  }, [storageKeyChanged, useItemSync]);

  const updateData = useCallback(
    (newData: T | ((prevData: T) => T)) => {
      if (storageKeyChanged) return;

      setDataState((prevData) => {
        const value =
          typeof newData === "function"
            ? (newData as (prevData: T) => T)(prevData.value)
            : newData;
        const updatedAt = nextUpdatedAt(prevData.updatedAt);
        const updatedData: SyncedData<T> = {
          value,
          updatedAt,
          lastModified: updatedAt,
          deviceId,
        };
        persistLocalData(updatedData);
        return updatedData;
      });
    },
    [deviceId, persistLocalData, storageKeyChanged],
  );

  const isSettled = useItemSync
    ? !storageKeyChanged &&
      (!isAuthenticated ||
        !userId ||
        (hasSyncedMetadata(localData) && itemSyncReady))
    : !storageKeyChanged &&
      (!isAuthenticated ||
        !userId ||
        (hasSyncedMetadata(localData) &&
          (reconciledUserRef.current === userId ||
            localFallbackSettledRef.current === userId) &&
          (!isRemoteFetching ||
            isRemoteReadError ||
            isRemoteRefetchError ||
            isRemotePaused) &&
          (isRemoteReadSuccessful ||
            isRemoteReadError ||
            isRemoteRefetchError ||
            isRemotePaused)));

  const syncError = useItemSync
    ? Boolean(isAuthenticated && userId) && itemSyncError
    : Boolean(isAuthenticated && userId) &&
      (isRemoteReadError || isRemoteRefetchError || isRemotePaused);

  return [
    storageKeyChanged ? defaultValue : (data.value ?? defaultValue),
    updateData,
    isSettled,
    syncError,
    { uploading, uploadFailed, lastSyncedAt },
  ] as const;
};

export default useSyncedStorage;
