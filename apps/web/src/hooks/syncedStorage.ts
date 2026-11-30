import { scheduleTimeSlots } from "@courseweb/shared";
import { normalizeGradebook } from "@/app/[lang]/(mods-pages)/student/grades/calculator";
import {
  CustomTimetableItem,
  CustomTimetableSlot,
  CustomTimetableStorage,
} from "@/types/timetable";

export interface SyncedData<T> {
  value: T;
  /** Kept for compatibility with records written before updatedAt was added. */
  lastModified: number;
  updatedAt: number;
  deviceId: string;
}

/** Keep the previous account-scoped record available without adding recovery UI. */
export const writeSyncedStorageBackup = <T>(
  storageKey: string,
  data: SyncedData<T>,
) => {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(
      getSyncedStorageBackupKey(storageKey),
      JSON.stringify(data),
    );
  } catch {
    // Backups are best effort; a full or unavailable localStorage must not
    // prevent the normal remote-wins reconciliation.
  }
};

export type MergeData<T> = (local: T, remote: T) => T;

export const ANONYMOUS_SYNCED_STORAGE_NAMESPACE = "nthumods-storage-anonymous";
const SYNCED_STORAGE_NAMESPACE_PREFIX = "nthumods-storage";

/**
 * Keep local synced-storage names aligned with the calendar database names:
 * anonymous data has an explicit namespace, while authenticated data uses a
 * stable subject-derived hash and never places the subject itself in a key.
 */
export const getSyncedStorageNamespace = (subject?: string | null) => {
  if (!subject) return ANONYMOUS_SYNCED_STORAGE_NAMESPACE;

  let firstHash = 2166136261;
  let secondHash = 2246822519;
  for (let index = 0; index < subject.length; index += 1) {
    const code = subject.charCodeAt(index);
    firstHash = Math.imul(firstHash ^ code, 16777619);
    secondHash = Math.imul(secondHash ^ (code + index), 16777619);
  }

  return `${SYNCED_STORAGE_NAMESPACE_PREFIX}-${(firstHash >>> 0)
    .toString(16)
    .padStart(8, "0")}${(secondHash >>> 0).toString(16).padStart(8, "0")}`;
};

export const getSyncedStorageKey = (key: string, subject?: string | null) =>
  `${getSyncedStorageNamespace(subject)}-${key}`;

export const getSyncedStorageBackupKey = (storageKey: string) =>
  `${storageKey}__backup`;

export interface CourseBackup<T = Record<string, string[]>> {
  savedAt: number;
  value: T;
}

const COURSE_BACKUP_LIMIT = 3;
const COURSE_BACKUP_MAX_JSON_BYTES = 32 * 1024;

export const getCourseBackupKey = (namespace: string) =>
  `nthumods-backup-${namespace}-courses`;

const hasCourses = (value: unknown) =>
  isRecord(value) &&
  Object.values(value).some(
    (semesterCourses) =>
      Array.isArray(semesterCourses) && semesterCourses.length > 0,
  );

const isCourseBackup = (value: unknown): value is CourseBackup =>
  isRecord(value) &&
  isFiniteNumber(value.savedAt) &&
  isRecord(value.value) &&
  hasCourses(value.value);

export const listCourseBackups = <T = Record<string, string[]>>(
  namespace: string,
): CourseBackup<T>[] => {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(getCourseBackupKey(namespace));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed.filter(isCourseBackup) as CourseBackup<T>[])
      : [];
  } catch {
    return [];
  }
};

/**
 * Support can inspect `listCourseBackups(namespace)` in devtools and call
 * `restoreCourseBackup(namespace, 0)` to retrieve the newest value. This
 * helper only returns data; support must explicitly write the returned value.
 */
export const restoreCourseBackup = <T = Record<string, string[]>>(
  namespace: string,
  index: number,
): T | undefined => {
  if (!Number.isInteger(index) || index < 0) return undefined;
  return listCourseBackups<T>(namespace)[index]?.value;
};

export const saveCourseBackup = <T>(namespace: string, value: T) => {
  if (typeof window === "undefined" || !hasCourses(value)) return;

  try {
    const previous = listCourseBackups<T>(namespace);
    const next = [
      { savedAt: Date.now(), value },
      ...previous.filter((backup) => !valuesEqual(backup.value, value)),
    ].slice(0, COURSE_BACKUP_LIMIT);
    let serialized = JSON.stringify(next);
    while (
      next.length > 1 &&
      serialized.length > COURSE_BACKUP_MAX_JSON_BYTES
    ) {
      next.pop();
      serialized = JSON.stringify(next);
    }
    if (serialized.length > COURSE_BACKUP_MAX_JSON_BYTES) return;
    window.localStorage.setItem(getCourseBackupKey(namespace), serialized);
  } catch {
    // Backups are best effort; unavailable, malformed, or full storage must
    // never prevent the normal local or remote timetable write.
  }
};

export const deleteCourseBackups = (namespace: string) => {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.removeItem(getCourseBackupKey(namespace));
  } catch {
    // Best effort cleanup when localStorage is unavailable.
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Empty snapshots are valid values; callers use timestamps to handle clears. */
const isMergeableValue = (value: unknown): boolean => {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "string") return value.length > 0;
  if (isRecord(value)) {
    const values = Object.values(value);
    return values.length > 0 && values.some(isMergeableValue);
  }
  return true;
};

const canMergeValues = (local: unknown, remote: unknown) =>
  (Array.isArray(local) && Array.isArray(remote)) ||
  (isRecord(local) &&
    !Array.isArray(local) &&
    isRecord(remote) &&
    !Array.isArray(remote));

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const LEGACY_DAY_CODES = "MTWRFSU";
const CLOCK_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const isClockTime = (value: unknown): value is string =>
  typeof value === "string" && CLOCK_TIME_PATTERN.test(value);

const clockMinutes = (value: string) => {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
};

const isValidCustomSlot = (value: unknown): value is CustomTimetableSlot =>
  isRecord(value) &&
  isFiniteNumber(value.day) &&
  Number.isInteger(value.day) &&
  value.day >= 0 &&
  value.day <= 6 &&
  isClockTime(value.start) &&
  isClockTime(value.end) &&
  clockMinutes(value.end) > clockMinutes(value.start);

const legacyScheduleToSlots = (schedule: unknown): CustomTimetableSlot[] => {
  if (!Array.isArray(schedule)) return [];

  const slots: CustomTimetableSlot[] = [];
  for (const entry of schedule) {
    if (typeof entry !== "string") continue;
    const tokens = entry.match(/.{2}/g) ?? [];
    const byDay = new Map<number, number[]>();
    for (const token of tokens) {
      const day = LEGACY_DAY_CODES.indexOf(token[0] ?? "");
      const period = scheduleTimeSlots.findIndex(
        (timeSlot) => timeSlot.time === token[1],
      );
      if (day < 0 || period < 0) continue;
      const periods = byDay.get(day) ?? [];
      periods.push(period);
      byDay.set(day, periods);
    }

    for (const [day, periods] of byDay) {
      const sorted = [...new Set(periods)].sort((a, b) => a - b);
      let group: number[] = [];
      const flush = () => {
        if (group.length === 0) return;
        const first = scheduleTimeSlots[group[0]!];
        const last = scheduleTimeSlots[group.at(-1)!];
        if (first && last) {
          slots.push({ day, start: first.start, end: last.end });
        }
        group = [];
      };
      for (const period of sorted) {
        if (group.length > 0 && period !== group.at(-1)! + 1) {
          flush();
        }
        group.push(period);
      }
      flush();
    }
  }
  return slots;
};

/**
 * Converts the pre-freeform custom-item shape at the storage boundary. Valid
 * slots are retained; malformed slots/legacy entries are ignored. An item
 * with no convertible slots is omitted because it cannot be rendered safely.
 */
export const normalizeCustomTimetableItem = (
  value: unknown,
): CustomTimetableItem | null => {
  if (!isRecord(value) || typeof value.id !== "string") return null;

  const slots = Array.isArray(value.slots)
    ? value.slots.filter(isValidCustomSlot)
    : legacyScheduleToSlots(value.schedule);
  if (slots.length === 0) return null;

  return {
    id: value.id,
    title: typeof value.title === "string" ? value.title : "",
    ...(typeof value.shortCode === "string" && { shortCode: value.shortCode }),
    ...(typeof value.venue === "string" && { venue: value.venue }),
    ...(typeof value.note === "string" && { note: value.note }),
    color: typeof value.color === "string" ? value.color : "#555555",
    slots,
  };
};

/** Normalize local, synced, legacy URL, and legacy-share custom-item maps. */
export const normalizeCustomTimetableStorage = (
  value: unknown,
): CustomTimetableStorage => {
  if (!isRecord(value)) return {};
  const normalized: CustomTimetableStorage = {};
  for (const [semester, items] of Object.entries(value)) {
    if (!Array.isArray(items)) continue;
    const nextItems = items
      .map(normalizeCustomTimetableItem)
      .filter((item): item is CustomTimetableItem => item !== null);
    if (nextItems.length > 0) normalized[semester] = nextItems;
  }
  return normalized;
};

export const hasSyncedMetadata = (
  value: unknown,
): value is SyncedData<unknown> =>
  isRecord(value) &&
  "value" in value &&
  isFiniteNumber(value.lastModified) &&
  isFiniteNumber(value.updatedAt) &&
  typeof value.deviceId === "string";

export const normalizeSyncedData = <T = unknown>(
  data: unknown,
  deviceId: string,
  now = Date.now(),
): SyncedData<T> => {
  if (isRecord(data) && "value" in data) {
    let lastModified = now;
    if (isFiniteNumber(data.lastModified)) {
      lastModified = data.lastModified;
    } else if (isFiniteNumber(data.updatedAt)) {
      lastModified = data.updatedAt;
    }
    const updatedAt = isFiniteNumber(data.updatedAt)
      ? data.updatedAt
      : lastModified;

    return {
      value: data.value as T,
      lastModified: Math.max(lastModified, updatedAt),
      updatedAt,
      deviceId:
        typeof data.deviceId === "string" && data.deviceId.length > 0
          ? data.deviceId
          : deviceId,
    };
  }

  return {
    value: data as T,
    lastModified: now,
    updatedAt: now,
    deviceId,
  };
};

/**
 * Decode an old unscoped local record for the anonymous namespace. The caller
 * deliberately keeps the old key, so migration is recoverable and never
 * silently discards a user's pre-namespace data.
 */
export const migrateLegacySyncedData = <T = unknown>(
  legacyRaw: string | null,
  scopedRaw: string | null,
  deviceId: string,
  now = Date.now(),
): SyncedData<T> | null => {
  if (!legacyRaw || scopedRaw !== null) return null;

  try {
    return normalizeSyncedData<T>(JSON.parse(legacyRaw), deviceId, now);
  } catch {
    return null;
  }
};

export const nextUpdatedAt = (previous: number, now = Date.now()) =>
  Math.max(now, previous + 1);

const isJsonOmittedValue = (value: unknown) =>
  value === undefined ||
  typeof value === "function" ||
  typeof value === "symbol";

const normalizeJsonNumber = (value: number) =>
  Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : null;

const valueAfterToJSON = (value: unknown): unknown => {
  if (
    value === null ||
    (typeof value !== "object" && typeof value !== "function")
  ) {
    return value;
  }

  const toJSON = (value as { toJSON?: unknown }).toJSON;
  return typeof toJSON === "function" ? toJSON.call(value) : value;
};

/**
 * Compare values at the JSON storage boundary without depending on object key
 * insertion order. Object members omitted by JSON.stringify remain omitted;
 * array members omitted by JSON.stringify compare as null, and array order is
 * significant.
 */
export const valuesEqual = (left: unknown, right: unknown): boolean => {
  if (isJsonOmittedValue(left) || isJsonOmittedValue(right)) {
    return isJsonOmittedValue(left) && isJsonOmittedValue(right);
  }

  const leftJsonValue = valueAfterToJSON(left);
  const rightJsonValue = valueAfterToJSON(right);
  if (leftJsonValue !== left || rightJsonValue !== right) {
    return valuesEqual(leftJsonValue, rightJsonValue);
  }

  if (typeof left === "number" || typeof right === "number") {
    if (typeof left === "number" && typeof right === "number") {
      return normalizeJsonNumber(left) === normalizeJsonNumber(right);
    }
    if (typeof left === "number" && !Number.isFinite(left)) {
      return right === null;
    }
    if (typeof right === "number" && !Number.isFinite(right)) {
      return left === null;
    }
    return false;
  }

  if (Object.is(left, right)) return true;

  if (left instanceof Date || right instanceof Date) {
    if (!(left instanceof Date) || !(right instanceof Date)) return false;
    const leftTime = left.getTime();
    const rightTime = right.getTime();
    return (
      leftTime === rightTime ||
      (Number.isNaN(leftTime) && Number.isNaN(rightTime))
    );
  }

  if (
    typeof left !== "object" ||
    left === null ||
    typeof right !== "object" ||
    right === null
  ) {
    return false;
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;

    for (let index = 0; index < left.length; index += 1) {
      const value = left[index];
      const leftValue = isJsonOmittedValue(value) ? null : value;
      const rightValue = isJsonOmittedValue(right[index]) ? null : right[index];
      if (!valuesEqual(leftValue, rightValue)) return false;
    }
    return true;
  }

  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(left).filter(
    (key) => !isJsonOmittedValue(leftRecord[key]),
  );
  const rightKeys = Object.keys(right).filter(
    (key) => !isJsonOmittedValue(rightRecord[key]),
  );
  if (leftKeys.length !== rightKeys.length) return false;
  const rightKeySet = new Set(rightKeys);

  return leftKeys.every(
    (key) =>
      rightKeySet.has(key) && valuesEqual(leftRecord[key], rightRecord[key]),
  );
};

export interface SyncedUpload {
  merge: boolean;
}

export interface SyncedReconciliation<T> {
  data: SyncedData<T>;
  persistLocal: boolean;
  upload?: SyncedUpload;
  backupLocal?: boolean;
}

/**
 * Reconcile one already identity-scoped local snapshot with its remote
 * snapshot. Keeping this decision pure makes the account-transition policy
 * testable without mounting the whole application provider.
 */
export const reconcileSyncedData = <T>(options: {
  local: SyncedData<T>;
  remote: SyncedData<T> | null;
  mergeData?: MergeData<T>;
  initial: boolean;
  deviceId: string;
  remoteReadSuccessful?: boolean;
  now?: number;
}): SyncedReconciliation<T> => {
  const {
    local,
    remote,
    mergeData,
    initial,
    deviceId,
    remoteReadSuccessful = true,
    now = Date.now(),
  } = options;

  if (!remoteReadSuccessful) {
    return { data: local, persistLocal: false };
  }

  const localIsUninitialized = local.updatedAt < 0;
  const canUploadLocal = !localIsUninitialized;
  const remoteResult = (data: SyncedData<T>): SyncedReconciliation<T> => ({
    data,
    persistLocal: !valuesEqual(local, data),
    ...(!localIsUninitialized &&
      remote &&
      !valuesEqual(local.value, remote.value) && { backupLocal: true }),
  });

  if (initial) {
    if (!remote || remote.updatedAt < 0) {
      return {
        data: local,
        persistLocal: false,
        ...(canUploadLocal && { upload: { merge: Boolean(mergeData) } }),
      };
    }

    if (localIsUninitialized) return remoteResult(remote);
    if (
      mergeData &&
      canMergeValues(local.value, remote.value) &&
      isMergeableValue(local.value) &&
      isMergeableValue(remote.value)
    ) {
      const mergedValue = mergeData(local.value, remote.value);
      if (valuesEqual(local.value, remote.value)) {
        return local.updatedAt >= remote.updatedAt
          ? { data: local, persistLocal: false }
          : remoteResult(remote);
      }
      if (valuesEqual(mergedValue, remote.value)) {
        return remoteResult(remote);
      }

      const updatedAt = nextUpdatedAt(
        Math.max(local.updatedAt, remote.updatedAt),
        now,
      );
      const merged: SyncedData<T> = {
        value: mergedValue,
        updatedAt,
        lastModified: updatedAt,
        deviceId,
      };
      return {
        data: merged,
        persistLocal: true,
        upload: { merge: true },
      };
    }

    if (local.updatedAt >= remote.updatedAt) {
      return {
        data: local,
        persistLocal: false,
        ...(canUploadLocal && { upload: { merge: false } }),
      };
    }
    return remoteResult(remote);
  }

  if (!remote || remote.updatedAt < 0) {
    return {
      data: local,
      persistLocal: false,
      ...(canUploadLocal && { upload: { merge: false } }),
    };
  }
  if (localIsUninitialized) return remoteResult(remote);
  if (local.updatedAt > remote.updatedAt) {
    return { data: local, persistLocal: false, upload: { merge: false } };
  }
  if (local.updatedAt < remote.updatedAt) {
    return remoteResult(remote);
  }
  return { data: local, persistLocal: false };
};

export const mergeCourseStorage = <T extends Record<string, string[]>>(
  local: T,
  remote: T,
): T => {
  const merged: Record<string, string[]> = {};
  const semesters = new Set([...Object.keys(local), ...Object.keys(remote)]);

  for (const semester of semesters) {
    merged[semester] = [
      ...new Set([...(local[semester] ?? []), ...(remote[semester] ?? [])]),
    ];
  }

  return merged as T;
};

export type CourseItemOperation =
  | { type: "put"; semester: string; courseId: string; position: number }
  | { type: "delete"; semester: string; courseId: string };

export type CourseItemChange = {
  semester: string;
  courseId: string;
  position: number;
  rev: number;
  deletedAt: number | null;
};

const courseItemKey = (semester: string, courseId: string) =>
  `${semester}\u0000${courseId}`;
type CoursePosition = { semester: string; courseId: string; position: number };

/** Derive durable per-item operations from the last server value and local edit. */
export const deriveCourseItemOperations = (
  previous: Record<string, string[]>,
  next: Record<string, string[]>,
): CourseItemOperation[] => {
  const previousPositions = new Map<string, CoursePosition>();
  const nextPositions = new Map<string, CoursePosition>();
  for (const [semester, courseIds] of Object.entries(previous)) {
    courseIds.forEach((courseId, position) =>
      previousPositions.set(courseItemKey(semester, courseId), {
        semester,
        courseId,
        position,
      }),
    );
  }
  for (const [semester, courseIds] of Object.entries(next)) {
    courseIds.forEach((courseId, position) =>
      nextPositions.set(courseItemKey(semester, courseId), {
        semester,
        courseId,
        position,
      }),
    );
  }

  const operations: CourseItemOperation[] = [];
  for (const [key, previousItem] of previousPositions) {
    if (!nextPositions.has(key)) {
      operations.push({
        type: "delete",
        semester: previousItem.semester,
        courseId: previousItem.courseId,
      });
    }
  }
  for (const [key, nextItem] of nextPositions) {
    const previousItem = previousPositions.get(key);
    if (
      !previousItem ||
      previousItem.semester !== nextItem.semester ||
      previousItem.position !== nextItem.position
    ) {
      operations.push({
        type: "put",
        semester: nextItem.semester,
        courseId: nextItem.courseId,
        position: nextItem.position,
      });
    }
  }
  return operations;
};

/** Apply pulled server rows or local pending operations to an ordered value. */
export const applyCourseItemChanges = (
  value: Record<string, string[]>,
  changes: CourseItemChange[],
): Record<string, string[]> => {
  const positions = new Map<string, CoursePosition & { rev: number }>();
  for (const [semester, courseIds] of Object.entries(value)) {
    courseIds.forEach((courseId, position) =>
      positions.set(courseItemKey(semester, courseId), {
        semester,
        courseId,
        position,
        rev: 0,
      }),
    );
  }
  for (const change of [...changes].sort(
    (left, right) => left.rev - right.rev,
  )) {
    const key = courseItemKey(change.semester, change.courseId);
    if (change.deletedAt !== null) {
      positions.delete(key);
    } else {
      positions.set(key, {
        semester: change.semester,
        courseId: change.courseId,
        position: change.position,
        rev: change.rev,
      });
    }
  }

  const grouped = new Map<string, Array<CoursePosition & { rev: number }>>();
  for (const item of positions.values()) {
    const items = grouped.get(item.semester) ?? [];
    items.push(item);
    grouped.set(item.semester, items);
  }
  const result: Record<string, string[]> = {};
  for (const [semester, items] of grouped) {
    items.sort(
      (left, right) =>
        left.position - right.position ||
        left.rev - right.rev ||
        left.courseId.localeCompare(right.courseId),
    );
    result[semester] = items.map((item) => item.courseId);
  }
  return result;
};

export const applyCourseItemOperations = (
  value: Record<string, string[]>,
  operations: CourseItemOperation[],
): Record<string, string[]> =>
  applyCourseItemChanges(
    value,
    operations.map((operation, index) => ({
      semester: operation.semester,
      courseId: operation.courseId,
      position: operation.type === "put" ? operation.position : 0,
      rev: Number.MAX_SAFE_INTEGER - operations.length + index,
      deletedAt: operation.type === "delete" ? 1 : null,
    })),
  );

export type ItemSyncKey =
  | "courses"
  | "course_favourites"
  | "timetable_custom_items"
  | "grades";
export type SyncedItemOperation =
  | { type: "put"; itemId: string; value: unknown; position: number | null }
  | { type: "delete"; itemId: string };
export type SyncedItemChange = {
  itemId: string;
  value: unknown;
  position: number | null;
  rev: number;
  deletedAt: number | null;
};
type SyncedItem = { itemId: string; value: unknown; position: number | null };
type PositionedSyncedItem = SyncedItem & { rev: number };

const syncedItemId = (group: string, id: string) => JSON.stringify([group, id]);
const parseSyncedItemId = (itemId: string): [string, string] | null => {
  try {
    const parsed: unknown = JSON.parse(itemId);
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "string" &&
      typeof parsed[1] === "string"
    ) {
      return [parsed[0], parsed[1]];
    }
  } catch {
    // Ignore an invalid stored identity when rebuilding the compatibility value.
  }
  return null;
};

/** Flatten a supported KV value into stable IDs and within-group ordering. */
export const toSyncedItems = (
  key: ItemSyncKey,
  value: unknown,
): SyncedItem[] => {
  if (key === "course_favourites") {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value.flatMap((entry) => {
      if (typeof entry !== "string" || !entry || seen.has(entry)) return [];
      seen.add(entry);
      return [{ itemId: entry, value: entry, position: seen.size - 1 }];
    });
  }
  if (key === "grades") {
    const book = normalizeGradebook(value);
    const items: SyncedItem[] = [];
    const seenEntries = new Set<string>();
    for (const entry of book.entries) {
      if (!entry.id || entry.id.includes("\u0000") || seenEntries.has(entry.id))
        continue;
      seenEntries.add(entry.id);
      items.push({
        itemId: syncedItemId("entry", entry.id),
        value: entry,
        position: seenEntries.size - 1,
      });
    }
    const seenSemesters = new Set<string>();
    for (const semester of book.semesters) {
      if (
        !semester.id ||
        semester.id.includes("\u0000") ||
        seenSemesters.has(semester.id)
      )
        continue;
      seenSemesters.add(semester.id);
      items.push({
        itemId: syncedItemId("semester", semester.id),
        value: semester,
        position: seenSemesters.size - 1,
      });
    }
    for (const field of ["currentGpa", "completedCredits"] as const) {
      const raw = book.baseline[field];
      if (raw.length > 0 && !raw.includes("\u0000")) {
        items.push({
          itemId: syncedItemId("baseline", field),
          value: raw,
          position: null,
        });
      }
    }
    return items;
  }
  if (!isRecord(value)) return [];

  const items: SyncedItem[] = [];
  for (const [group, entries] of Object.entries(value)) {
    if (!Array.isArray(entries)) continue;
    if (key === "courses") {
      const seen = new Set<string>();
      for (const entry of entries) {
        if (typeof entry !== "string" || !entry || seen.has(entry)) continue;
        seen.add(entry);
        items.push({
          itemId: syncedItemId(group, entry),
          value: { semester: group, courseId: entry },
          position: seen.size - 1,
        });
      }
      continue;
    }
    const byId = new Map<string, SyncedItem>();
    entries.forEach((entry, index) => {
      if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id) return;
      byId.set(entry.id, {
        itemId: syncedItemId(group, entry.id),
        value: entry,
        position: index,
      });
    });
    items.push(...byId.values());
  }
  return items;
};

const orderedSyncedItems = (items: Iterable<PositionedSyncedItem>) =>
  [...items].sort(
    (left, right) =>
      (left.position ?? Number.MAX_SAFE_INTEGER) -
        (right.position ?? Number.MAX_SAFE_INTEGER) ||
      left.rev - right.rev ||
      left.itemId.localeCompare(right.itemId),
  );

const buildSyncedValue = (
  key: ItemSyncKey,
  items: Iterable<PositionedSyncedItem>,
): unknown => {
  const ordered = orderedSyncedItems(items);
  if (key === "course_favourites") {
    return ordered
      .map((item) => item.value)
      .filter((value): value is string => typeof value === "string");
  }
  if (key === "grades") {
    const entries: unknown[] = [];
    const semesters: unknown[] = [];
    const baseline = { currentGpa: "", completedCredits: "" };
    for (const item of ordered) {
      const identity = parseSyncedItemId(item.itemId);
      if (!identity) continue;
      const [group, id] = identity;
      if (group === "entry" && isRecord(item.value) && item.value.id === id) {
        entries.push(item.value);
      } else if (
        group === "semester" &&
        isRecord(item.value) &&
        item.value.id === id
      ) {
        semesters.push(item.value);
      } else if (
        group === "baseline" &&
        (id === "currentGpa" || id === "completedCredits") &&
        typeof item.value === "string" &&
        !item.value.includes("\u0000")
      ) {
        baseline[id] = item.value;
      }
    }
    return normalizeGradebook({ entries, semesters, baseline });
  }
  const grouped = new Map<string, unknown[]>();
  for (const item of ordered) {
    const identity = parseSyncedItemId(item.itemId);
    if (!identity) continue;
    const [group, id] = identity;
    const value =
      key === "courses" && isRecord(item.value)
        ? item.value.courseId
        : key === "courses"
          ? id
          : item.value;
    if (
      key === "timetable_custom_items" &&
      (!isRecord(value) || value.id !== id)
    )
      continue;
    if (key === "courses" && typeof value !== "string") continue;
    const groupItems = grouped.get(group) ?? [];
    groupItems.push(value);
    grouped.set(group, groupItems);
  }
  return Object.fromEntries(grouped);
};

/** Apply server item changes to the last server-derived whole value. */
export const applySyncedItemChanges = (
  key: ItemSyncKey,
  value: unknown,
  changes: SyncedItemChange[],
): unknown => {
  const items = new Map<string, PositionedSyncedItem>(
    toSyncedItems(key, value).map((item) => [item.itemId, { ...item, rev: 0 }]),
  );
  for (const change of [...changes].sort(
    (left, right) => left.rev - right.rev,
  )) {
    if (change.deletedAt !== null) {
      items.delete(change.itemId);
    } else {
      items.set(change.itemId, {
        itemId: change.itemId,
        value: change.value,
        position: change.position,
        rev: change.rev,
      });
    }
  }
  return buildSyncedValue(key, items.values());
};

export const applySyncedItemOperations = (
  key: ItemSyncKey,
  value: unknown,
  operations: SyncedItemOperation[],
) =>
  applySyncedItemChanges(
    key,
    value,
    operations.map((operation, index) => ({
      itemId: operation.itemId,
      value: operation.type === "put" ? operation.value : null,
      position: operation.type === "put" ? operation.position : null,
      rev: Number.MAX_SAFE_INTEGER - operations.length + index,
      deletedAt: operation.type === "delete" ? 1 : null,
    })),
  );

/** Derive item changes, including per-item edits and ordering changes. */
export const deriveSyncedItemOperations = (
  key: ItemSyncKey,
  previous: unknown,
  next: unknown,
): SyncedItemOperation[] => {
  const previousItems = new Map(
    toSyncedItems(key, previous).map((item) => [item.itemId, item]),
  );
  const nextItems = new Map(
    toSyncedItems(key, next).map((item) => [item.itemId, item]),
  );
  const operations: SyncedItemOperation[] = [];
  for (const [itemId] of previousItems) {
    if (!nextItems.has(itemId)) operations.push({ type: "delete", itemId });
  }
  for (const [itemId, item] of nextItems) {
    const previousItem = previousItems.get(itemId);
    if (
      !previousItem ||
      previousItem.position !== item.position ||
      !valuesEqual(previousItem.value, item.value)
    ) {
      operations.push({ type: "put", ...item });
    }
  }
  return operations;
};

/** First sync is pull-first and emits only local IDs absent from server rows. */
export const deriveFirstSyncedItemAdditions = (
  key: ItemSyncKey,
  localValue: unknown,
  pulledItems: SyncedItemChange[],
): SyncedItemOperation[] => {
  const serverIds = new Set(pulledItems.map((item) => item.itemId));
  const nextPositionByGroup = new Map<string, number>();
  for (const item of pulledItems) {
    if (item.deletedAt !== null || item.position === null) continue;
    const group =
      key === "course_favourites"
        ? ""
        : (parseSyncedItemId(item.itemId)?.[0] ?? "");
    nextPositionByGroup.set(
      group,
      Math.max(nextPositionByGroup.get(group) ?? 0, item.position + 1),
    );
  }
  const additions: SyncedItemOperation[] = [];
  for (const item of toSyncedItems(key, localValue)) {
    if (serverIds.has(item.itemId)) continue;
    if (item.position === null) {
      additions.push({ ...item, position: null, type: "put" });
      serverIds.add(item.itemId);
      continue;
    }
    const group =
      key === "course_favourites"
        ? ""
        : (parseSyncedItemId(item.itemId)?.[0] ?? "");
    const position = nextPositionByGroup.get(group) ?? 0;
    additions.push({ ...item, position, type: "put" });
    nextPositionByGroup.set(group, position + 1);
    serverIds.add(item.itemId);
  }
  return additions;
};

export const mergeCustomTimetableStorage = <
  T extends Record<string, Array<{ id: string }>>,
>(
  local: T,
  remote: T,
): T => {
  const merged: Record<string, Array<{ id: string }>> = {};
  const semesters = new Set([...Object.keys(local), ...Object.keys(remote)]);

  for (const semester of semesters) {
    const byId = new Map<string, { id: string }>();
    const remoteItems = Array.isArray(remote[semester]) ? remote[semester] : [];
    const localItems = Array.isArray(local[semester]) ? local[semester] : [];
    for (const item of remoteItems) byId.set(item.id, item);
    // Local values win when the same item was edited on this device.
    for (const item of localItems) byId.set(item.id, item);
    merged[semester] = [...byId.values()];
  }

  return merged as T;
};

export const mergeStringArray = (local: string[], remote: string[]) => [
  ...new Set([...local, ...remote]),
];
