import { Prisma } from "@prisma/client";
import prisma from "../client";
import { tableSql } from "../db/table";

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

export type CourseItemsResult = {
  rev: number;
  items: CourseItemChange[];
  hasMore: boolean;
  value: CoursesValue;
  changed: boolean;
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

type CourseItemsTransaction = {
  $executeRaw(query: Prisma.Sql): Promise<number>;
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
};

type CourseItemsDatabase = {
  $transaction<T>(
    callback: (transaction: CourseItemsTransaction) => Promise<T>,
  ): Promise<T>;
};

type ItemRow = {
  semester: string;
  courseId: string;
  position: number;
  rev: bigint | number;
  deletedAt: Date | null;
  modifiedAt: number;
};

export type CourseItemStateRow = ItemRow;

type StateRow = { lastRev: bigint | number; legacyImported: boolean };

const MAX_PULL_ITEMS = 5_000;
const rowKey = (semester: string, courseId: string) =>
  `${semester}\u0000${courseId}`;
const revisionNumber = (rev: bigint | number) => Number(rev);

const normalizeCoursesValue = (value: unknown): CoursesValue => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: CoursesValue = {};
  for (const [semester, rawIds] of Object.entries(value)) {
    if (!Array.isArray(rawIds) || semester.includes("\u0000")) continue;
    const ids = [
      ...new Set(
        rawIds.filter(
          (id): id is string =>
            typeof id === "string" && !id.includes("\u0000"),
        ),
      ),
    ];
    if (ids.length > 0) result[semester] = ids;
  }
  return result;
};

const resultValue = (rows: Iterable<ItemRow>): CoursesValue => {
  const bySemester = new Map<string, ItemRow[]>();
  for (const row of rows) {
    if (row.deletedAt) continue;
    const semesterRows = bySemester.get(row.semester) ?? [];
    semesterRows.push(row);
    bySemester.set(row.semester, semesterRows);
  }

  const value: CoursesValue = {};
  for (const [semester, semesterRows] of bySemester) {
    semesterRows.sort(
      (left, right) =>
        left.position - right.position ||
        revisionNumber(left.rev) - revisionNumber(right.rev) ||
        left.courseId.localeCompare(right.courseId),
    );
    value[semester] = semesterRows.map((row) => row.courseId);
  }
  return value;
};

const changeFromRow = (row: ItemRow): CourseItemChange => ({
  semester: row.semester,
  courseId: row.courseId,
  position: row.position,
  rev: revisionNumber(row.rev),
  deletedAt: row.deletedAt?.getTime() ?? null,
});

export const explodeLegacyCoursesValue = (
  value: unknown,
  firstRev: number,
  modifiedAt: number,
): { items: CourseItemStateRow[]; lastRev: number } => {
  let lastRev = firstRev;
  const items: CourseItemStateRow[] = [];
  for (const [semester, courseIds] of Object.entries(
    normalizeCoursesValue(value),
  )) {
    courseIds.forEach((courseId, position) => {
      lastRev += 1;
      items.push({
        semester,
        courseId,
        position,
        rev: BigInt(lastRev),
        deletedAt: null,
        modifiedAt,
      });
    });
  }
  return { items, lastRev };
};

export const mergeCourseItemOperations = (options: {
  rows: CourseItemStateRow[];
  baseRev: number;
  firstRev: number;
  operations: CourseItemOperation[];
  now: number;
}) => {
  const rowsByKey = new Map(
    options.rows.map((row) => [rowKey(row.semester, row.courseId), row]),
  );
  const changedRows: CourseItemStateRow[] = [];
  let lastRev = options.firstRev;
  for (const operation of options.operations) {
    const key = rowKey(operation.semester, operation.courseId);
    const current = rowsByKey.get(key);
    if (current && revisionNumber(current.rev) > options.baseRev) continue;
    if (operation.type === "delete" && current?.deletedAt) continue;
    if (
      operation.type === "put" &&
      current &&
      !current.deletedAt &&
      current.position === operation.position
    ) {
      continue;
    }

    lastRev += 1;
    const row: CourseItemStateRow = {
      semester: operation.semester,
      courseId: operation.courseId,
      position:
        operation.type === "put"
          ? operation.position
          : (current?.position ?? 0),
      rev: BigInt(lastRev),
      deletedAt: operation.type === "delete" ? new Date(options.now) : null,
      modifiedAt: options.now,
    };
    rowsByKey.set(key, row);
    changedRows.push(row);
  }

  return {
    rows: [...rowsByKey.values()],
    changedRows,
    lastRev,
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
  const desired = normalizeCoursesValue(options.value);
  const desiredPositions = new Map<
    string,
    { semester: string; courseId: string; position: number }
  >();
  for (const [semester, courseIds] of Object.entries(desired)) {
    courseIds.forEach((courseId, position) =>
      desiredPositions.set(rowKey(semester, courseId), {
        semester,
        courseId,
        position,
      }),
    );
  }

  const rowsByKey = new Map(
    options.rows.map((row) => [rowKey(row.semester, row.courseId), row]),
  );
  const changedRows: CourseItemStateRow[] = [];
  let lastRev = options.firstRev;
  const incomingTime = Math.max(options.updatedAt, options.lastModified);
  const nextPositionBySemester = new Map<string, number>();
  for (const row of rowsByKey.values()) {
    if (row.deletedAt) continue;
    nextPositionBySemester.set(
      row.semester,
      Math.max(nextPositionBySemester.get(row.semester) ?? 0, row.position + 1),
    );
  }
  const apply = (operation: CourseItemOperation) => {
    const key = rowKey(operation.semester, operation.courseId);
    const current = rowsByKey.get(key);
    const row: CourseItemStateRow = {
      semester: operation.semester,
      courseId: operation.courseId,
      position:
        operation.type === "put"
          ? operation.position
          : (current?.position ?? 0),
      rev: BigInt(++lastRev),
      deletedAt: operation.type === "delete" ? new Date(options.now) : null,
      modifiedAt: options.now,
    };
    rowsByKey.set(key, row);
    changedRows.push(row);
  };

  for (const [key, desiredItem] of desiredPositions) {
    const current = rowsByKey.get(key);
    if (options.merge) {
      // Merge writes are first-sync unions: retain every existing live item and
      // its position, and append only items that can safely be restored.
      if (current && !current.deletedAt) continue;
      if (current?.deletedAt && incomingTime <= current.deletedAt.getTime()) {
        // Legacy clients have no revision cursor. Clock skew can only affect
        // restoring a course another device deleted.
        continue;
      }
      const position = nextPositionBySemester.get(desiredItem.semester) ?? 0;
      apply({
        type: "put",
        semester: desiredItem.semester,
        courseId: desiredItem.courseId,
        position,
      });
      nextPositionBySemester.set(desiredItem.semester, position + 1);
      continue;
    }

    if (current?.deletedAt && incomingTime <= current.deletedAt.getTime()) {
      // Legacy clients have no revision cursor. Clock skew can only affect
      // restoring a course another device deleted.
      continue;
    }
    if (
      current &&
      !current.deletedAt &&
      current.position === desiredItem.position
    ) {
      continue;
    }
    apply({
      type: "put",
      semester: desiredItem.semester,
      courseId: desiredItem.courseId,
      position: desiredItem.position,
    });
  }

  if (!options.merge) {
    for (const [key, current] of rowsByKey) {
      if (current.deletedAt || desiredPositions.has(key)) continue;
      apply({
        type: "delete",
        semester: current.semester,
        courseId: current.courseId,
      });
    }
  }

  return {
    rows: [...rowsByKey.values()],
    changedRows,
    lastRev,
    value: resultValue(rowsByKey.values()),
  };
};

const readState = async (tx: CourseItemsTransaction, userId: string) => {
  const rows = await tx.$queryRaw<StateRow[]>(Prisma.sql`
    SELECT "lastRev", "legacyImported"
    FROM ${tableSql("user_course_storage_state")}
    WHERE "userId" = ${userId}
  `);
  return rows[0];
};

const lockUser = async (tx: CourseItemsTransaction, userId: string) => {
  // The lock serializes first-time migration, writes, and cursor snapshots for
  // one user. It uses no table name and is safe in PgBouncer transaction mode.
  await tx.$executeRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext('courses-items'))`,
  );
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO ${tableSql("user_course_storage_state")}
      ("userId", "lastRev", "legacyImported")
    VALUES (${userId}, 0, FALSE)
    ON CONFLICT ("userId") DO NOTHING
  `);
};

const readItems = async (
  tx: CourseItemsTransaction,
  userId: string,
  lockRows = false,
) =>
  tx.$queryRaw<ItemRow[]>(Prisma.sql`
    SELECT "semester", "courseId", "position", "rev", "deletedAt", "modifiedAt"
    FROM ${tableSql("user_course_storage_items")}
    WHERE "userId" = ${userId}
    ${lockRows ? Prisma.raw("FOR UPDATE") : Prisma.empty}
  `);

const writeItem = async (
  tx: CourseItemsTransaction,
  userId: string,
  row: ItemRow,
) => {
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO ${tableSql("user_course_storage_items")}
      ("userId", "semester", "courseId", "position", "rev", "deletedAt", "modifiedAt")
    VALUES (
      ${userId}, ${row.semester}, ${row.courseId}, ${row.position},
      ${row.rev}, ${row.deletedAt}, ${row.modifiedAt}
    )
    ON CONFLICT ("userId", "semester", "courseId") DO UPDATE SET
      "position" = EXCLUDED."position",
      "rev" = EXCLUDED."rev",
      "deletedAt" = EXCLUDED."deletedAt",
      "modifiedAt" = EXCLUDED."modifiedAt"
  `);
};

const writeState = async (
  tx: CourseItemsTransaction,
  userId: string,
  lastRev: number,
  legacyImported: boolean,
) => {
  await tx.$executeRaw(Prisma.sql`
    UPDATE ${tableSql("user_course_storage_state")}
    SET "lastRev" = ${lastRev}, "legacyImported" = ${legacyImported}
    WHERE "userId" = ${userId}
  `);
};

const writeDerivedBlob = async (
  tx: CourseItemsTransaction,
  userId: string,
  value: CoursesValue,
  now: number,
) => {
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO ${tableSql("user_storage")}
      ("userId", "key", "value", "updatedAt", "lastModified", "deviceId")
    VALUES (${userId}, 'courses', ${JSON.stringify(value)}::jsonb, ${now}, ${now}, 'courses-items')
    ON CONFLICT ("userId", "key") DO UPDATE SET
      "value" = EXCLUDED."value",
      -- Keep the legacy blob timestamp monotonic so its client-clock staleness
      -- gate remains usable after item-protocol writes.
      "updatedAt" = GREATEST(COALESCE("user_storage"."updatedAt", -1) + 1, EXCLUDED."updatedAt"),
      "lastModified" = GREATEST(COALESCE("user_storage"."lastModified", -1) + 1, EXCLUDED."lastModified"),
      "deviceId" = EXCLUDED."deviceId"
  `);
};

const readLegacyBlobUpdatedAt = async (
  tx: CourseItemsTransaction,
  userId: string,
) => {
  const rows = await tx.$queryRaw<
    Array<{ updatedAt: number | null }>
  >(Prisma.sql`
    SELECT "updatedAt"
    FROM ${tableSql("user_storage")}
    WHERE "userId" = ${userId} AND "key" = 'courses'
    FOR UPDATE
  `);
  return rows[0]?.updatedAt;
};

const ensureLegacyImported = async (
  tx: CourseItemsTransaction,
  userId: string,
  state: StateRow,
  rows: ItemRow[],
) => {
  if (state.legacyImported) return { state, rows, changed: false };

  let lastRev = revisionNumber(state.lastRev);
  let importedRows = rows;
  if (rows.length === 0) {
    const legacyRecords = await tx.$queryRaw<
      Array<{ value: unknown; updatedAt: number | null; lastModified: number }>
    >(Prisma.sql`
      SELECT "value", "updatedAt", "lastModified"
      FROM ${tableSql("user_storage")}
      WHERE "userId" = ${userId} AND "key" = 'courses'
      FOR UPDATE
    `);
    const legacyRecord = legacyRecords[0];
    const modifiedAt =
      legacyRecord?.updatedAt ?? legacyRecord?.lastModified ?? Date.now();
    const exploded = explodeLegacyCoursesValue(
      legacyRecord?.value,
      lastRev,
      modifiedAt,
    );
    lastRev = exploded.lastRev;
    for (const row of exploded.items) await writeItem(tx, userId, row);
    importedRows = [...importedRows, ...exploded.items];
  }

  await writeState(tx, userId, lastRev, true);
  return {
    state: { lastRev: BigInt(lastRev), legacyImported: true },
    rows: importedRows,
    changed: lastRev !== revisionNumber(state.lastRev),
  };
};

export class PostgresCourseItemsStore implements CourseItemsStore {
  constructor(
    private readonly db: CourseItemsDatabase = prisma,
    private readonly now: () => number = Date.now,
  ) {}

  async pull(userId: string, sinceRev: number): Promise<CourseItemsResult> {
    return this.db.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const initialState = await readState(tx, userId);
      if (!initialState)
        throw new Error("Course item sync state was not created");
      const imported = await ensureLegacyImported(
        tx,
        userId,
        initialState,
        await readItems(tx, userId),
      );
      const changedRows = imported.rows
        .filter((row) => revisionNumber(row.rev) > sinceRev)
        .sort(
          (left, right) => revisionNumber(left.rev) - revisionNumber(right.rev),
        );
      const hasMore = changedRows.length > MAX_PULL_ITEMS;
      const page = changedRows.slice(0, MAX_PULL_ITEMS);
      const currentRev = revisionNumber(imported.state.lastRev);
      const rev = hasMore ? revisionNumber(page.at(-1)!.rev) : currentRev;
      return {
        rev,
        items: page.map(changeFromRow),
        hasMore,
        value: resultValue(imported.rows),
        changed: imported.changed,
      };
    });
  }

  async push(
    userId: string,
    baseRev: number,
    operations: CourseItemOperation[],
  ): Promise<CourseItemsResult> {
    return this.db.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const initialState = await readState(tx, userId);
      if (!initialState)
        throw new Error("Course item sync state was not created");
      const imported = await ensureLegacyImported(
        tx,
        userId,
        initialState,
        await readItems(tx, userId, true),
      );
      const now = this.now();
      const merged = mergeCourseItemOperations({
        rows: imported.rows,
        baseRev,
        firstRev: revisionNumber(imported.state.lastRev),
        operations,
        now,
      });
      for (const row of merged.changedRows) await writeItem(tx, userId, row);
      const didChange =
        imported.changed ||
        merged.lastRev !== revisionNumber(initialState.lastRev);
      if (didChange) {
        await writeState(tx, userId, merged.lastRev, true);
        await writeDerivedBlob(tx, userId, resultValue(merged.rows), now);
      }
      const allRows = merged.rows;
      const newRows = allRows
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
        value: resultValue(allRows),
        changed: didChange,
      };
    });
  }

  async applyLegacyWrite(
    userId: string,
    value: unknown,
    updatedAt: number,
    lastModified: number,
    merge: boolean,
  ) {
    return this.db.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const initialState = await readState(tx, userId);
      if (!initialState)
        throw new Error("Course item sync state was not created");
      const storedUpdatedAt = await readLegacyBlobUpdatedAt(tx, userId);
      const imported = await ensureLegacyImported(
        tx,
        userId,
        initialState,
        await readItems(tx, userId, true),
      );
      if (
        !merge &&
        storedUpdatedAt !== undefined &&
        storedUpdatedAt !== null &&
        updatedAt <= storedUpdatedAt
      ) {
        return {
          value: resultValue(imported.rows),
          changed: imported.changed,
        };
      }
      const now = this.now();
      const translated = translateLegacyCourseWrite({
        rows: imported.rows,
        value,
        updatedAt,
        lastModified,
        merge,
        firstRev: revisionNumber(imported.state.lastRev),
        now,
      });
      for (const row of translated.changedRows)
        await writeItem(tx, userId, row);
      const didChange =
        imported.changed ||
        translated.lastRev !== revisionNumber(initialState.lastRev);

      if (didChange) {
        await writeState(tx, userId, translated.lastRev, true);
        await writeDerivedBlob(tx, userId, translated.value, now);
      }
      return { value: translated.value, changed: didChange };
    });
  }
}
