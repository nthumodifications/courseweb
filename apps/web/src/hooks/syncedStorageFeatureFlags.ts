/** Read at render time so tests and feature rollout overrides can change it. */
export const isSyncedStorageItemSyncEnabled = () =>
  import.meta.env.VITE_KV_COURSES_ITEMS_SYNC === "true";
