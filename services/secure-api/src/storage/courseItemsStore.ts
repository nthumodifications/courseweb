import { Prisma } from "@prisma/client";
import prisma from "../client";
import { tableSql } from "../db/table";

export const ITEM_SYNC_KEYS = [
  "courses",
  "course_favourites",
  "timetable_custom_items",
  "grades",
] as const;
export type ItemSyncKey = (typeof ITEM_SYNC_KEYS)[number];

export type KeyedItemOperation =
  | { type: "put"; itemId: string; value: unknown; position: number | null }
  | { type: "delete"; itemId: string };
export type KeyedItemChange = {
  itemId: string;
  value: unknown;
  position: number | null;
  rev: number;
  deletedAt: number | null;
};
export type KeyedItemsResult = {
  rev: number;
  items: KeyedItemChange[];
  hasMore: boolean;
  value: unknown;
  changed: boolean;
};
export interface KeyedItemStore {
  pull(
    userId: string,
    key: ItemSyncKey,
    sinceRev: number,
  ): Promise<KeyedItemsResult>;
  push(
    userId: string,
    key: ItemSyncKey,
    baseRev: number,
    operations: KeyedItemOperation[],
  ): Promise<KeyedItemsResult>;
  applyLegacyWrite(
    userId: string,
    key: ItemSyncKey,
    value: unknown,
    updatedAt: number,
    lastModified: number,
    merge: boolean,
  ): Promise<{ value: unknown; changed: boolean }>;
}

// Compatibility types and pure helpers keep the courses-specific contract
// covered while its implementation now uses the shared keyed store below.
export type CoursesValue = Record<string, string[]>;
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
export type CourseItemsResult = Omit<KeyedItemsResult, "items" | "value"> & {
  items: CourseItemChange[];
  value: CoursesValue;
};
export interface CourseItemsStore {
  pull(userId: string, sinceRev: number): Promise<CourseItemsResult>;
  push(
    userId: string,
    baseRev: number,
    operations: CourseItemOperation[],
  ): Promise<CourseItemsResult>;
  applyLegacyWrite(
    userId: string,
    value: unknown,
    updatedAt: number,
    lastModified: number,
    merge: boolean,
  ): Promise<{ value: CoursesValue; changed: boolean }>;
}

type ItemRow = {
  itemId: string;
  value: unknown;
  position: number | null;
  rev: bigint | number;
  deletedAt: Date | null;
  modifiedAt: number;
};
type StateRow = { lastRev: bigint | number; legacyImported: boolean };
type ItemTransaction = {
  $executeRaw(query: Prisma.Sql): Promise<number>;
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
};
type ItemDatabase = {
  $transaction<T>(
    callback: (transaction: ItemTransaction) => Promise<T>,
  ): Promise<T>;
};

const MAX_PULL_ITEMS = 5_000;
const revisionNumber = (rev: bigint | number) => Number(rev);
const storageItemId = (group: string, id: string) =>
  JSON.stringify([group, id]);
const parseStorageItemId = (itemId: string): [string, string] | null => {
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
    // An invalid identity is ignored while deriving the compatibility value.
  }
  return null;
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const canonicalJson = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort((left, right) => left.localeCompare(right))
        .flatMap((key) =>
          value[key] === undefined ? [] : [[key, canonicalJson(value[key])]],
        ),
    );
  }
  return value;
};
const sameJson = (left: unknown, right: unknown) =>
  JSON.stringify(canonicalJson(left)) === JSON.stringify(canonicalJson(right));

export const GRADE_LETTERS = [
  "A+",
  "A",
  "A-",
  "B+",
  "B",
  "B-",
  "C+",
  "C",
  "C-",
  "F",
] as const;
const GRADE_LETTER_SET = new Set<string>(GRADE_LETTERS);
const GRADE_BASELINE_FIELDS = ["currentGpa", "completedCredits"] as const;
const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;
const validItemId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && !value.includes("\u0000");

const parseGradeEntry = (raw: unknown) => {
  if (
    !isRecord(raw) ||
    !validItemId(raw["id"]) ||
    typeof raw["courseName"] !== "string" ||
    typeof raw["credits"] !== "number" ||
    !Number.isFinite(raw["credits"]) ||
    raw["credits"] <= 0
  )
    return null;
  const score = inRange(raw["score"], 0, 100) ? raw["score"] : null;
  const letterGrade =
    typeof raw["letterGrade"] === "string" &&
    GRADE_LETTER_SET.has(raw["letterGrade"])
      ? raw["letterGrade"]
      : null;
  if (score === null && letterGrade === null) return null;
  return {
    id: raw["id"],
    courseName: raw["courseName"],
    credits: raw["credits"],
    score,
    letterGrade,
  };
};

const parseGradeSemester = (raw: unknown) => {
  if (
    !isRecord(raw) ||
    !validItemId(raw["id"]) ||
    typeof raw["name"] !== "string" ||
    !inRange(raw["gpa"], 0, 4.3) ||
    typeof raw["credits"] !== "number" ||
    !Number.isFinite(raw["credits"]) ||
    raw["credits"] <= 0
  )
    return null;
  return {
    id: raw["id"],
    name: raw["name"],
    gpa: raw["gpa"],
    credits: raw["credits"],
    cumulativeGpa: inRange(raw["cumulativeGpa"], 0, 4.3)
      ? raw["cumulativeGpa"]
      : null,
  };
};

const normalizeGradeItems = (value: unknown): NormalizedStorageItem[] => {
  if (!isRecord(value)) return [];
  const items: NormalizedStorageItem[] = [];
  const pushList = <T extends { id: string }>(
    group: "entry" | "semester",
    rawList: unknown,
    parse: (item: unknown) => T | null,
  ) => {
    if (!Array.isArray(rawList)) return;
    const byId = new Map<string, NormalizedStorageItem>();
    let position = 0;
    for (const raw of rawList) {
      const parsed = parse(raw);
      if (!parsed) continue;
      byId.set(parsed.id, {
        itemId: storageItemId(group, parsed.id),
        value: parsed,
        position: byId.get(parsed.id)?.position ?? position++,
      });
    }
    items.push(...byId.values());
  };
  pushList("entry", value["entries"], parseGradeEntry);
  pushList("semester", value["semesters"], parseGradeSemester);
  if (isRecord(value["baseline"])) {
    for (const field of GRADE_BASELINE_FIELDS) {
      const raw = value["baseline"][field];
      if (validItemId(raw)) {
        items.push({
          itemId: storageItemId("baseline", field),
          value: raw,
          position: null,
        });
      }
    }
  }
  return items;
};

const isGradeBaselineField = (
  value: string,
): value is (typeof GRADE_BASELINE_FIELDS)[number] =>
  value === "currentGpa" || value === "completedCredits";

const gradebookFromRows = (liveRows: ItemRow[]) => {
  const entries: unknown[] = [];
  const semesters: unknown[] = [];
  const baseline = { currentGpa: "", completedCredits: "" };
  for (const row of liveRows) {
    const identity = parseStorageItemId(row.itemId);
    if (!identity) continue;
    const [group, id] = identity;
    if (group === "entry") {
      const parsed = parseGradeEntry(row.value);
      if (parsed?.id === id) entries.push(parsed);
    } else if (group === "semester") {
      const parsed = parseGradeSemester(row.value);
      if (parsed?.id === id) semesters.push(parsed);
    } else if (
      group === "baseline" &&
      isGradeBaselineField(id) &&
      typeof row.value === "string" &&
      !row.value.includes("\u0000")
    ) {
      baseline[id] = row.value;
    }
  }
  return { entries, semesters, baseline };
};

export type NormalizedStorageItem = {
  itemId: string;
  value: unknown;
  position: number | null;
};

/** Convert each supported whole-value shape to its ordered independent items. */
export const normalizeStorageItems = (
  key: ItemSyncKey,
  value: unknown,
): NormalizedStorageItem[] => {
  if (key === "course_favourites") {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const items: NormalizedStorageItem[] = [];
    for (const raw of value) {
      if (
        typeof raw !== "string" ||
        !raw ||
        raw.includes("\u0000") ||
        seen.has(raw)
      )
        continue;
      seen.add(raw);
      items.push({ itemId: raw, value: raw, position: items.length });
    }
    return items;
  }

  if (key === "grades") {
    return normalizeGradeItems(value);
  }

  if (!isRecord(value)) return [];
  const items: NormalizedStorageItem[] = [];
  for (const [group, rawItems] of Object.entries(value)) {
    if (group.includes("\u0000") || !Array.isArray(rawItems)) continue;
    if (key === "courses") {
      const seen = new Set<string>();
      for (const raw of rawItems) {
        if (
          typeof raw !== "string" ||
          !raw ||
          raw.includes("\u0000") ||
          seen.has(raw)
        )
          continue;
        seen.add(raw);
        items.push({
          itemId: storageItemId(group, raw),
          value: { semester: group, courseId: raw },
          position: seen.size - 1,
        });
      }
      continue;
    }

    const byId = new Map<string, NormalizedStorageItem>();
    rawItems.forEach((raw, index) => {
      if (
        !isRecord(raw) ||
        typeof raw["id"] !== "string" ||
        !raw["id"] ||
        raw["id"].includes("\u0000")
      )
        return;
      byId.set(raw["id"], {
        itemId: storageItemId(group, raw["id"]),
        value: raw,
        position: index,
      });
    });
    items.push(...byId.values());
  }
  return items;
};

const itemGroup = (
  key: ItemSyncKey,
  row: Pick<ItemRow, "itemId" | "value">,
) => {
  if (key === "course_favourites") return "";
  return parseStorageItemId(row.itemId)?.[0] ?? "";
};

const orderedRows = (rows: Iterable<ItemRow>) =>
  [...rows].sort(
    (left, right) =>
      (left.position ?? Number.MAX_SAFE_INTEGER) -
        (right.position ?? Number.MAX_SAFE_INTEGER) ||
      revisionNumber(left.rev) - revisionNumber(right.rev) ||
      left.itemId.localeCompare(right.itemId),
  );

const valueFromRows = (key: ItemSyncKey, rows: Iterable<ItemRow>): unknown => {
  const liveRows = orderedRows(
    [...rows].filter((row) => row.deletedAt === null),
  );
  if (key === "course_favourites") {
    return liveRows
      .map((row) => row.value)
      .filter((value): value is string => typeof value === "string");
  }
  if (key === "grades") {
    return gradebookFromRows(liveRows);
  }
  const grouped = new Map<string, unknown[]>();
  for (const row of liveRows) {
    const identity = parseStorageItemId(row.itemId);
    if (!identity) continue;
    const [group, id] = identity;
    const values = grouped.get(group) ?? [];
    if (key === "courses") {
      if (isRecord(row.value) && typeof row.value["courseId"] === "string") {
        values.push(row.value["courseId"]);
      } else {
        values.push(id);
      }
    } else if (isRecord(row.value) && row.value["id"] === id) {
      values.push(row.value);
    }
    grouped.set(group, values);
  }
  return Object.fromEntries(grouped);
};

const changeFromRow = (row: ItemRow): KeyedItemChange => ({
  itemId: row.itemId,
  value: row.value,
  position: row.position,
  rev: revisionNumber(row.rev),
  deletedAt: row.deletedAt?.getTime() ?? null,
});

export const mergeKeyedItemOperations = (options: {
  rows: ItemRow[];
  baseRev: number;
  firstRev: number;
  operations: KeyedItemOperation[];
  now: number;
}) => {
  const rowsById = new Map(options.rows.map((row) => [row.itemId, row]));
  const changedRows: ItemRow[] = [];
  let lastRev = options.firstRev;
  for (const operation of options.operations) {
    const current = rowsById.get(operation.itemId);
    if (current && revisionNumber(current.rev) > options.baseRev) continue;
    if (operation.type === "delete" && current?.deletedAt) continue;
    if (
      operation.type === "put" &&
      current &&
      current.deletedAt === null &&
      current.position === operation.position &&
      sameJson(current.value, operation.value)
    )
      continue;

    const row: ItemRow = {
      itemId: operation.itemId,
      value:
        operation.type === "put" ? operation.value : (current?.value ?? null),
      position:
        operation.type === "put"
          ? operation.position
          : (current?.position ?? null),
      rev: BigInt(++lastRev),
      deletedAt: operation.type === "delete" ? new Date(options.now) : null,
      modifiedAt: options.now,
    };
    rowsById.set(operation.itemId, row);
    changedRows.push(row);
  }
  return { rows: [...rowsById.values()], changedRows, lastRev };
};

export const translateLegacyItemWrite = (options: {
  key: ItemSyncKey;
  rows: ItemRow[];
  value: unknown;
  updatedAt: number;
  lastModified: number;
  merge?: boolean;
  firstRev: number;
  now: number;
}) => {
  const desiredItems = normalizeStorageItems(options.key, options.value);
  const desiredById = new Map(desiredItems.map((item) => [item.itemId, item]));
  const rowsById = new Map(options.rows.map((row) => [row.itemId, row]));
  const changedRows: ItemRow[] = [];
  let lastRev = options.firstRev;
  const incomingTime = Math.max(options.updatedAt, options.lastModified);
  const nextPositionByGroup = new Map<string, number>();
  for (const row of rowsById.values()) {
    if (row.deletedAt) continue;
    const group = itemGroup(options.key, row);
    nextPositionByGroup.set(
      group,
      Math.max(nextPositionByGroup.get(group) ?? 0, (row.position ?? -1) + 1),
    );
  }
  const apply = (item: NormalizedStorageItem, deleted: boolean) => {
    const current = rowsById.get(item.itemId);
    const row: ItemRow = {
      itemId: item.itemId,
      value: item.value,
      position: item.position,
      rev: BigInt(++lastRev),
      deletedAt: deleted ? new Date(options.now) : null,
      modifiedAt: options.now,
    };
    // A tombstone keeps its previous value and order, since deletion is a
    // state transition for that item rather than a replacement payload.
    if (deleted && current) {
      row.value = current.value;
      row.position = current.position;
    }
    rowsById.set(item.itemId, row);
    changedRows.push(row);
  };

  for (const item of desiredItems) {
    const current = rowsById.get(item.itemId);
    if (options.merge) {
      // Merge writes only add missing items. They never edit or remove live
      // rows; the client timestamp only decides whether a tombstone revives.
      if (current && current.deletedAt === null) continue;
      if (current?.deletedAt && incomingTime <= current.deletedAt.getTime())
        continue;
      if (item.position === null) {
        apply(item, false);
        continue;
      }
      const group = itemGroup(options.key, {
        itemId: item.itemId,
        value: item.value,
      });
      const position = nextPositionByGroup.get(group) ?? 0;
      apply({ ...item, position }, false);
      nextPositionByGroup.set(group, position + 1);
      continue;
    }

    if (current?.deletedAt && incomingTime <= current.deletedAt.getTime())
      continue;
    if (
      current &&
      current.deletedAt === null &&
      current.position === item.position &&
      sameJson(current.value, item.value)
    )
      continue;
    apply(item, false);
  }

  if (!options.merge) {
    for (const [itemId, current] of rowsById) {
      if (current.deletedAt || desiredById.has(itemId)) continue;
      apply({ itemId, value: current.value, position: current.position }, true);
    }
  }
  const rows = [...rowsById.values()];
  return {
    rows,
    changedRows,
    lastRev,
    value: valueFromRows(options.key, rows),
  };
};

// Courses-specific pure helper adapters retained for the step-1 contract.
type CourseItemStateRow = {
  semester: string;
  courseId: string;
  position: number;
  rev: bigint | number;
  deletedAt: Date | null;
  modifiedAt: number;
};
export type { CourseItemStateRow };
const courseRowsToItems = (rows: CourseItemStateRow[]): ItemRow[] =>
  rows.map((row) => ({
    itemId: storageItemId(row.semester, row.courseId),
    value: { semester: row.semester, courseId: row.courseId },
    position: row.position,
    rev: row.rev,
    deletedAt: row.deletedAt,
    modifiedAt: row.modifiedAt,
  }));
const itemsToCourseRows = (rows: ItemRow[]): CourseItemStateRow[] =>
  rows.flatMap((row) => {
    const identity = parseStorageItemId(row.itemId);
    return identity
      ? [
          {
            semester: identity[0],
            courseId: identity[1],
            position: row.position ?? 0,
            rev: row.rev,
            deletedAt: row.deletedAt,
            modifiedAt: row.modifiedAt,
          },
        ]
      : [];
  });
export const explodeLegacyCoursesValue = (
  value: unknown,
  firstRev: number,
  modifiedAt: number,
): { items: CourseItemStateRow[]; lastRev: number } => {
  let lastRev = firstRev;
  const items = normalizeStorageItems("courses", value).map((item) => ({
    ...item,
    rev: BigInt(++lastRev),
    deletedAt: null,
    modifiedAt,
  }));
  return { items: itemsToCourseRows(items), lastRev };
};
export const mergeCourseItemOperations = (options: {
  rows: CourseItemStateRow[];
  baseRev: number;
  firstRev: number;
  operations: CourseItemOperation[];
  now: number;
}) => {
  const merged = mergeKeyedItemOperations({
    rows: courseRowsToItems(options.rows),
    baseRev: options.baseRev,
    firstRev: options.firstRev,
    operations: options.operations.map((operation) => ({
      type: operation.type,
      itemId: storageItemId(operation.semester, operation.courseId),
      ...(operation.type === "put" && {
        value: { semester: operation.semester, courseId: operation.courseId },
        position: operation.position,
      }),
    })) as KeyedItemOperation[],
    now: options.now,
  });
  return {
    ...merged,
    rows: itemsToCourseRows(merged.rows),
    changedRows: itemsToCourseRows(merged.changedRows),
  };
};
export const translateLegacyCourseWrite = (options: {
  rows: CourseItemStateRow[];
  value: unknown;
  updatedAt: number;
  lastModified: number;
  merge?: boolean;
  firstRev: number;
  now: number;
}) => {
  const translated = translateLegacyItemWrite({
    key: "courses",
    ...options,
    rows: courseRowsToItems(options.rows),
  });
  return {
    ...translated,
    rows: itemsToCourseRows(translated.rows),
    changedRows: itemsToCourseRows(translated.changedRows),
  };
};

const readState = async (
  tx: ItemTransaction,
  userId: string,
  key: ItemSyncKey,
) => {
  const rows = await tx.$queryRaw<StateRow[]>(Prisma.sql`
    SELECT "lastRev", "legacyImported"
    FROM ${tableSql("user_storage_item_state")}
    WHERE "userId" = ${userId} AND "key" = ${key}
  `);
  return rows[0];
};
const lockUserKey = async (
  tx: ItemTransaction,
  userId: string,
  key: ItemSyncKey,
) => {
  await tx.$executeRaw(Prisma.sql`
    SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(${key}))
  `);
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO ${tableSql("user_storage_item_state")}
      ("userId", "key", "lastRev", "legacyImported")
    VALUES (${userId}, ${key}, 0, FALSE)
    ON CONFLICT ("userId", "key") DO NOTHING
  `);
};
const readItems = async (
  tx: ItemTransaction,
  userId: string,
  key: ItemSyncKey,
  lockRows = false,
) =>
  tx.$queryRaw<ItemRow[]>(Prisma.sql`
    SELECT "itemId", "value", "position", "rev", "deletedAt", "modifiedAt"
    FROM ${tableSql("user_storage_items")}
    WHERE "userId" = ${userId} AND "key" = ${key}
    ${lockRows ? Prisma.raw("FOR UPDATE") : Prisma.empty}
  `);
const writeItem = async (
  tx: ItemTransaction,
  userId: string,
  key: ItemSyncKey,
  row: ItemRow,
) => {
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO ${tableSql("user_storage_items")}
      ("userId", "key", "itemId", "value", "position", "rev", "deletedAt", "modifiedAt")
    VALUES (
      ${userId}, ${key}, ${row.itemId}, ${JSON.stringify(row.value)}::jsonb,
      ${row.position}, ${row.rev}, ${row.deletedAt}, ${row.modifiedAt}
    )
    ON CONFLICT ("userId", "key", "itemId") DO UPDATE SET
      "value" = EXCLUDED."value",
      "position" = EXCLUDED."position",
      "rev" = EXCLUDED."rev",
      "deletedAt" = EXCLUDED."deletedAt",
      "modifiedAt" = EXCLUDED."modifiedAt"
  `);
};
const writeState = async (
  tx: ItemTransaction,
  userId: string,
  key: ItemSyncKey,
  lastRev: number,
  legacyImported: boolean,
) => {
  await tx.$executeRaw(Prisma.sql`
    UPDATE ${tableSql("user_storage_item_state")}
    SET "lastRev" = ${lastRev}, "legacyImported" = ${legacyImported}
    WHERE "userId" = ${userId} AND "key" = ${key}
  `);
};
const writeDerivedBlob = async (
  tx: ItemTransaction,
  userId: string,
  key: ItemSyncKey,
  value: unknown,
  now: number,
) => {
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO ${tableSql("user_storage")}
      ("userId", "key", "value", "updatedAt", "lastModified", "deviceId")
    VALUES (${userId}, ${key}, ${JSON.stringify(value)}::jsonb, ${now}, ${now}, 'items-sync')
    ON CONFLICT ("userId", "key") DO UPDATE SET
      "value" = EXCLUDED."value",
      "updatedAt" = GREATEST(COALESCE("user_storage"."updatedAt", -1) + 1, EXCLUDED."updatedAt"),
      "lastModified" = GREATEST(COALESCE("user_storage"."lastModified", -1) + 1, EXCLUDED."lastModified"),
      "deviceId" = EXCLUDED."deviceId"
  `);
};
const readLegacyBlob = async (
  tx: ItemTransaction,
  userId: string,
  key: ItemSyncKey,
) =>
  tx.$queryRaw<
    Array<{ value: unknown; updatedAt: number | null; lastModified: number }>
  >(Prisma.sql`
    SELECT "value", "updatedAt", "lastModified"
    FROM ${tableSql("user_storage")}
    WHERE "userId" = ${userId} AND "key" = ${key}
    FOR UPDATE
  `);
const readLegacyBlobUpdatedAt = async (
  tx: ItemTransaction,
  userId: string,
  key: ItemSyncKey,
) => {
  const rows = await tx.$queryRaw<
    Array<{ updatedAt: number | null }>
  >(Prisma.sql`
    SELECT "updatedAt"
    FROM ${tableSql("user_storage")}
    WHERE "userId" = ${userId} AND "key" = ${key}
    FOR UPDATE
  `);
  return rows[0]?.updatedAt;
};
const ensureLegacyImported = async (
  tx: ItemTransaction,
  userId: string,
  key: ItemSyncKey,
  state: StateRow,
  rows: ItemRow[],
  now: number,
) => {
  if (state.legacyImported) return { state, rows, changed: false };
  let lastRev = revisionNumber(state.lastRev);
  let importedRows = rows;
  if (rows.length === 0) {
    const legacyRecords = await readLegacyBlob(tx, userId, key);
    const legacyRecord = legacyRecords[0];
    const modifiedAt =
      legacyRecord?.updatedAt ?? legacyRecord?.lastModified ?? now;
    const imported = normalizeStorageItems(key, legacyRecord?.value).map(
      (item) => ({
        ...item,
        rev: BigInt(++lastRev),
        deletedAt: null,
        modifiedAt,
      }),
    );
    for (const row of imported) await writeItem(tx, userId, key, row);
    importedRows = [...rows, ...imported];
  }
  await writeState(tx, userId, key, lastRev, true);
  return {
    state: { lastRev: BigInt(lastRev), legacyImported: true },
    rows: importedRows,
    changed: lastRev !== revisionNumber(state.lastRev),
  };
};

export class PostgresKeyedItemStore implements KeyedItemStore {
  constructor(
    private readonly db: ItemDatabase = prisma,
    private readonly now: () => number = Date.now,
  ) {}

  async pull(
    userId: string,
    key: ItemSyncKey,
    sinceRev: number,
  ): Promise<KeyedItemsResult> {
    return this.db.$transaction(async (tx) => {
      await lockUserKey(tx, userId, key);
      const initialState = await readState(tx, userId, key);
      if (!initialState)
        throw new Error("Keyed item sync state was not created");
      const imported = await ensureLegacyImported(
        tx,
        userId,
        key,
        initialState,
        await readItems(tx, userId, key),
        this.now(),
      );
      const changedRows = imported.rows
        .filter((row) => revisionNumber(row.rev) > sinceRev)
        .sort(
          (left, right) => revisionNumber(left.rev) - revisionNumber(right.rev),
        );
      const hasMore = changedRows.length > MAX_PULL_ITEMS;
      const page = changedRows.slice(0, MAX_PULL_ITEMS);
      const currentRev = revisionNumber(imported.state.lastRev);
      return {
        rev: hasMore ? revisionNumber(page.at(-1)!.rev) : currentRev,
        items: page.map(changeFromRow),
        hasMore,
        value: valueFromRows(key, imported.rows),
        changed: imported.changed,
      };
    });
  }

  async push(
    userId: string,
    key: ItemSyncKey,
    baseRev: number,
    operations: KeyedItemOperation[],
  ): Promise<KeyedItemsResult> {
    return this.db.$transaction(async (tx) => {
      await lockUserKey(tx, userId, key);
      const initialState = await readState(tx, userId, key);
      if (!initialState)
        throw new Error("Keyed item sync state was not created");
      const imported = await ensureLegacyImported(
        tx,
        userId,
        key,
        initialState,
        await readItems(tx, userId, key, true),
        this.now(),
      );
      const now = this.now();
      const merged = mergeKeyedItemOperations({
        rows: imported.rows,
        baseRev,
        firstRev: revisionNumber(imported.state.lastRev),
        operations,
        now,
      });
      for (const row of merged.changedRows)
        await writeItem(tx, userId, key, row);
      const didChange =
        imported.changed ||
        merged.lastRev !== revisionNumber(initialState.lastRev);
      if (didChange) {
        await writeState(tx, userId, key, merged.lastRev, true);
        await writeDerivedBlob(
          tx,
          userId,
          key,
          valueFromRows(key, merged.rows),
          now,
        );
      }
      const newRows = merged.rows
        .filter((row) => revisionNumber(row.rev) > baseRev)
        .sort(
          (left, right) => revisionNumber(left.rev) - revisionNumber(right.rev),
        );
      const hasMore = newRows.length > MAX_PULL_ITEMS;
      const page = newRows.slice(0, MAX_PULL_ITEMS);
      return {
        rev: hasMore ? revisionNumber(page.at(-1)!.rev) : merged.lastRev,
        items: page.map(changeFromRow),
        hasMore,
        value: valueFromRows(key, merged.rows),
        changed: didChange,
      };
    });
  }

  async applyLegacyWrite(
    userId: string,
    key: ItemSyncKey,
    value: unknown,
    updatedAt: number,
    lastModified: number,
    merge: boolean,
  ) {
    return this.db.$transaction(async (tx) => {
      await lockUserKey(tx, userId, key);
      const initialState = await readState(tx, userId, key);
      if (!initialState)
        throw new Error("Keyed item sync state was not created");
      const storedUpdatedAt = await readLegacyBlobUpdatedAt(tx, userId, key);
      const imported = await ensureLegacyImported(
        tx,
        userId,
        key,
        initialState,
        await readItems(tx, userId, key, true),
        this.now(),
      );
      if (
        !merge &&
        storedUpdatedAt !== undefined &&
        storedUpdatedAt !== null &&
        updatedAt <= storedUpdatedAt
      ) {
        return {
          value: valueFromRows(key, imported.rows),
          changed: imported.changed,
        };
      }
      const now = this.now();
      const translated = translateLegacyItemWrite({
        key,
        rows: imported.rows,
        value,
        updatedAt,
        lastModified,
        merge,
        firstRev: revisionNumber(imported.state.lastRev),
        now,
      });
      for (const row of translated.changedRows)
        await writeItem(tx, userId, key, row);
      const didChange =
        imported.changed ||
        translated.lastRev !== revisionNumber(initialState.lastRev);
      if (didChange) {
        await writeState(tx, userId, key, translated.lastRev, true);
        await writeDerivedBlob(tx, userId, key, translated.value, now);
      }
      return { value: translated.value, changed: didChange };
    });
  }
}

/** Courses adapter retained for callers and tests from step 1. */
export class PostgresCourseItemsStore implements CourseItemsStore {
  private readonly store: PostgresKeyedItemStore;

  constructor(db: ItemDatabase = prisma, now: () => number = Date.now) {
    this.store = new PostgresKeyedItemStore(db, now);
  }

  async pull(userId: string, sinceRev: number): Promise<CourseItemsResult> {
    const result = await this.store.pull(userId, "courses", sinceRev);
    return {
      ...result,
      value: result.value as CoursesValue,
      items: result.items.flatMap((item) => {
        const identity = parseStorageItemId(item.itemId);
        return identity
          ? [
              {
                semester: identity[0],
                courseId: identity[1],
                position: item.position ?? 0,
                rev: item.rev,
                deletedAt: item.deletedAt,
              },
            ]
          : [];
      }),
    };
  }

  async push(
    userId: string,
    baseRev: number,
    operations: CourseItemOperation[],
  ): Promise<CourseItemsResult> {
    const result = await this.store.push(
      userId,
      "courses",
      baseRev,
      operations.map((operation) => ({
        type: operation.type,
        itemId: storageItemId(operation.semester, operation.courseId),
        ...(operation.type === "put" && {
          value: { semester: operation.semester, courseId: operation.courseId },
          position: operation.position,
        }),
      })) as KeyedItemOperation[],
    );
    return {
      ...result,
      value: result.value as CoursesValue,
      items: result.items.flatMap((item) => {
        const identity = parseStorageItemId(item.itemId);
        return identity
          ? [
              {
                semester: identity[0],
                courseId: identity[1],
                position: item.position ?? 0,
                rev: item.rev,
                deletedAt: item.deletedAt,
              },
            ]
          : [];
      }),
    };
  }

  async applyLegacyWrite(
    userId: string,
    value: unknown,
    updatedAt: number,
    lastModified: number,
    merge: boolean,
  ) {
    const result = await this.store.applyLegacyWrite(
      userId,
      "courses",
      value,
      updatedAt,
      lastModified,
      merge,
    );
    return { ...result, value: result.value as CoursesValue };
  }
}
