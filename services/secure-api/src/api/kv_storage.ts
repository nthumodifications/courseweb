import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import { userRateLimit } from "../middleware/userRateLimit";
import { getFirebaseAdmin } from "../config/firebase_admin";
import { validKeys } from "./kv_storage_contract";
import {
  createUserStorageStore,
  resolveUserStorageMode,
  resolveItemSyncEnabled,
  type UserStore,
  type UserStorageMode,
} from "../storage/userStore";
import type { Prisma } from "@prisma/client";
import {
  GRADE_LETTERS,
  ITEM_SYNC_KEYS,
  PostgresKeyedItemStore,
  type ItemSyncKey,
  type KeyedItemOperation,
  type KeyedItemStore,
} from "../storage/courseItemsStore";
import {
  jsonValueSchema,
  kvKeyParamSchema,
  MAX_REQUEST_BODY_BYTES,
  MAX_JSON_VALUE_BYTES,
  getBoundedJsonViolation,
  payloadTooLarge,
  zodValidationError,
} from "../utils/payload_limits";

type SecureApiEnv = {
  Variables: {
    user: {
      userId: string;
    };
  };
};

type KvStorageDependencies = {
  auth?: MiddlewareHandler<SecureApiEnv>;
  rateLimit?: MiddlewareHandler<SecureApiEnv>;
  getFirebaseAdmin?: typeof getFirebaseAdmin;
  mode?: UserStorageMode;
  itemStore?: KeyedItemStore;
  userStore?: UserStore;
};

const lazyRequireAuth = (scopes: string[]) =>
  (async (c, next) => {
    const { requireAuth } = await import("../middleware/requireAuth");
    return (requireAuth(scopes) as unknown as MiddlewareHandler<SecureApiEnv>)(
      c,
      next,
    );
  }) as MiddlewareHandler<SecureApiEnv>;

const courseItemIdSchema = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !value.includes("\u0000"), "invalid_item_id");

export const createKvStorageApp = ({
  auth = lazyRequireAuth(["kv"]),
  rateLimit = userRateLimit as MiddlewareHandler<SecureApiEnv>,
  getFirebaseAdmin: getAdmin = getFirebaseAdmin,
  mode: configuredMode,
  itemStore = new PostgresKeyedItemStore(),
  userStore: injectedUserStore,
}: KvStorageDependencies = {}) => {
  const mode = resolveUserStorageMode(configuredMode);
  const itemSyncEnabled = resolveItemSyncEnabled(mode);
  const itemKeyParamSchema = z.object({ key: z.enum(ITEM_SYNC_KEYS) });
  const positionSchema = z.number().int().min(0).max(100_000);
  const semesterSchema = courseItemIdSchema(12);
  const customItemSchema = z
    .object({
      id: courseItemIdSchema(128),
      title: z.string().max(256),
      shortCode: z.string().max(64).optional(),
      venue: z.string().max(256).optional(),
      note: z.string().max(2_048).optional(),
      color: z.string().max(64),
      slots: z
        .array(
          z
            .object({
              day: z.number().int().min(0).max(6),
              start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
              end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
            })
            .strict(),
        )
        .min(1)
        .max(100),
    })
    .strict()
    .superRefine((item, ctx) => {
      item.slots.forEach((slot, index) => {
        if (slot.end <= slot.start) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["slots", index, "end"],
            message: "invalid_custom_item_slot",
          });
        }
      });
    });
  const legacyCustomItemSchema = z
    .union([
      customItemSchema,
      z
        .object({
          id: courseItemIdSchema(128),
          title: z.string().max(256).optional(),
          shortCode: z.string().max(64).optional(),
          venue: z.string().max(256).optional(),
          note: z.string().max(2_048).optional(),
          color: z.string().max(64).optional(),
          schedule: z.array(z.string().max(128)).max(100),
        })
        .passthrough(),
    ])
    .superRefine((value, ctx) => {
      const violation = getBoundedJsonViolation(value, {
        maxBytes: 32 * 1024,
        maxDepth: 16,
        tooLargeCode: "value_too_large",
        tooDeepCode: "value_too_deep",
      });
      if (violation)
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: violation });
    });
  const gradeLetterSchema = z.enum(GRADE_LETTERS);
  const gradeEntrySchema = z
    .object({
      id: courseItemIdSchema(128),
      courseName: z.string().max(256),
      credits: z.number().finite().positive().max(1_000),
      score: z.number().finite().min(0).max(100).nullable(),
      letterGrade: gradeLetterSchema.nullable(),
    })
    .strict()
    .refine(
      (entry) => entry.score !== null || entry.letterGrade !== null,
      "invalid_grade_entry",
    );
  const semesterRecordSchema = z
    .object({
      id: courseItemIdSchema(128),
      name: z.string().max(256),
      gpa: z.number().finite().min(0).max(4.3),
      credits: z.number().finite().positive().max(1_000),
      cumulativeGpa: z.number().finite().min(0).max(4.3).nullable(),
    })
    .strict();
  const gradeBaselineValueSchema = courseItemIdSchema(64);
  const legacyGradebookSchema = z
    .object({
      entries: z
        .array(z.object({ id: courseItemIdSchema(128) }).passthrough())
        .max(2_000)
        .optional(),
      semesters: z
        .array(z.object({ id: courseItemIdSchema(128) }).passthrough())
        .max(500)
        .optional(),
      baseline: z
        .object({
          currentGpa: z.string().max(64).optional(),
          completedCredits: z.string().max(64).optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough()
    .superRefine((value, ctx) => {
      const violation = getBoundedJsonViolation(value, {
        maxBytes: MAX_JSON_VALUE_BYTES,
        maxDepth: 16,
        tooLargeCode: "value_too_large",
        tooDeepCode: "value_too_deep",
      });
      if (violation)
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: violation });
    });
  const isGradeIdentityMatch = (
    identity: unknown,
    value: unknown,
    position: number | null,
  ) => {
    if (
      !Array.isArray(identity) ||
      identity.length !== 2 ||
      typeof identity[0] !== "string" ||
      typeof identity[1] !== "string"
    ) {
      return false;
    }
    const [group, id] = identity;
    if (group === "entry") {
      return (
        position !== null &&
        gradeEntrySchema.safeParse(value).success &&
        (value as { id: string }).id === id
      );
    }
    if (group === "semester") {
      return (
        position !== null &&
        semesterRecordSchema.safeParse(value).success &&
        (value as { id: string }).id === id
      );
    }
    if (group === "baseline") {
      return (
        position === null &&
        (id === "currentGpa" || id === "completedCredits") &&
        typeof value === "string" &&
        value.length > 0 &&
        !value.includes("\u0000")
      );
    }
    return false;
  };
  const itemValueSchemas: Record<ItemSyncKey, z.ZodTypeAny> = {
    courses: z
      .object({ semester: semesterSchema, courseId: courseItemIdSchema(128) })
      .strict(),
    course_favourites: courseItemIdSchema(128),
    timetable_custom_items: customItemSchema,
    grades: z.union([
      gradeEntrySchema,
      semesterRecordSchema,
      gradeBaselineValueSchema,
    ]),
  };
  const legacyValueSchemas: Record<ItemSyncKey, z.ZodTypeAny> = {
    courses: z.record(
      semesterSchema,
      z.array(courseItemIdSchema(128)).max(10_000),
    ),
    course_favourites: z.array(courseItemIdSchema(128)).max(10_000),
    timetable_custom_items: z.record(
      semesterSchema,
      z.array(legacyCustomItemSchema).max(2_000),
    ),
    grades: legacyGradebookSchema,
  };
  const makeItemPushSchema = (key: ItemSyncKey) => {
    const putSchema = z
      .object({
        type: z.literal("put"),
        itemId: z
          .string()
          .min(1)
          .max(512)
          .refine((value) => !value.includes("\u0000"), "invalid_item_id"),
        value: itemValueSchemas[key],
        position: positionSchema.nullable(),
      })
      .strict();
    const deleteSchema = z
      .object({
        type: z.literal("delete"),
        itemId: z
          .string()
          .min(1)
          .max(512)
          .refine((value) => !value.includes("\u0000"), "invalid_item_id"),
      })
      .strict();
    return z
      .object({
        baseRev: z.number().int().nonnegative().safe(),
        operations: z
          .array(z.discriminatedUnion("type", [putSchema, deleteSchema]))
          .max(1_000, "too_many_items"),
      })
      .superRefine((payload, ctx) => {
        const seen = new Set<string>();
        for (const operation of payload.operations) {
          if (seen.has(operation.itemId)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: "duplicate_item_operation",
            });
            return;
          }
          seen.add(operation.itemId);
          if (operation.type === "put") {
            let identity: unknown;
            try {
              identity = JSON.parse(operation.itemId);
            } catch {
              identity = null;
            }
            const identityMatches =
              key === "course_favourites"
                ? operation.itemId === operation.value
                : key === "grades"
                  ? isGradeIdentityMatch(
                      identity,
                      operation.value,
                      operation.position,
                    )
                  : Array.isArray(identity) &&
                    identity.length === 2 &&
                    (key === "courses"
                      ? identity[0] === operation.value.semester &&
                        identity[1] === operation.value.courseId
                      : typeof identity[0] === "string" &&
                        identity[0].length <= 12 &&
                        !identity[0].includes("\u0000") &&
                        identity[1] === operation.value.id);
            if (!identityMatches) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "invalid_item_id",
              });
              return;
            }
            const itemViolation = getBoundedJsonViolation(operation.value, {
              maxBytes: key === "timetable_custom_items" ? 32 * 1024 : 2 * 1024,
              maxDepth: 16,
              tooLargeCode: "value_too_large",
              tooDeepCode: "value_too_deep",
            });
            if (itemViolation) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: itemViolation,
              });
              return;
            }
          }
        }
        const encoded = JSON.stringify(payload);
        if (
          new TextEncoder().encode(encoded).byteLength > MAX_JSON_VALUE_BYTES
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "value_too_large",
          });
        }
      });
  };
  const itemPushSchemas = ITEM_SYNC_KEYS.map(makeItemPushSchema);
  const itemPushSchema = z.union([
    itemPushSchemas[0]!,
    itemPushSchemas[1]!,
    itemPushSchemas[2]!,
    itemPushSchemas[3]!,
  ]);
  const itemPullQuerySchema = z.object({
    sinceRev: z.coerce.number().int().nonnegative().safe(),
  });
  const getUserStore = (c: Parameters<MiddlewareHandler<SecureApiEnv>>[0]) =>
    injectedUserStore ??
    createUserStorageStore({
      mode,
      getFirestore: () => getAdmin(c).adminFirestore,
    });
  return new Hono<SecureApiEnv>()
    .use(
      "*",
      bodyLimit({
        maxSize: MAX_REQUEST_BODY_BYTES,
        onError: payloadTooLarge,
      }),
    )
    .get(
      "/items/:key/pull",
      zValidator("param", itemKeyParamSchema, zodValidationError),
      zValidator("query", itemPullQuerySchema, zodValidationError),
      auth,
      rateLimit,
      async (c) => {
        const { key } = c.req.valid("param");
        if (!itemSyncEnabled) {
          return c.json(
            {
              error:
                key === "courses"
                  ? "courses_item_sync_unavailable"
                  : "item_sync_unavailable",
            },
            503,
          );
        }
        const { sinceRev } = c.req.valid("query");
        const result = await itemStore.pull(c.var.user.userId, key, sinceRev);
        if (result.changed) {
          await getUserStore(c).refreshShadow?.(c.var.user.userId, key);
        }
        return c.json({
          rev: result.rev,
          items: result.items,
          hasMore: result.hasMore,
        });
      },
    )
    .post(
      "/items/:key/push",
      zValidator("param", itemKeyParamSchema, zodValidationError),
      zValidator("json", itemPushSchema, zodValidationError),
      auth,
      rateLimit,
      async (c) => {
        const { key } = c.req.valid("param");
        if (!itemSyncEnabled) {
          return c.json(
            {
              error:
                key === "courses"
                  ? "courses_item_sync_unavailable"
                  : "item_sync_unavailable",
            },
            503,
          );
        }
        const keyedPayload = makeItemPushSchema(key).safeParse(
          c.req.valid("json"),
        );
        if (!keyedPayload.success) {
          return zodValidationError(keyedPayload, c);
        }
        const { baseRev, operations } = keyedPayload.data;
        const result = await itemStore.push(
          c.var.user.userId,
          key,
          baseRev,
          operations as KeyedItemOperation[],
        );
        if (result.changed) {
          await getUserStore(c).refreshShadow?.(c.var.user.userId, key);
        }
        return c.json({
          rev: result.rev,
          items: result.items,
          hasMore: result.hasMore,
        });
      },
    )
    .get(
      "/:key",
      zValidator("param", kvKeyParamSchema, zodValidationError),
      auth,
      rateLimit,
      async (c) => {
        const { key } = c.req.valid("param");
        if (!validKeys.includes(key)) {
          return c.json({ error: "invalid_key" }, 400);
        }
        const store = getUserStore(c);
        const data = await store.get(c.var.user.userId, key);
        if (!data) {
          return c.json({ error: "Not found" }, 404);
        }
        return c.json(data);
      },
    )
    .post(
      "/:key",
      zValidator("param", kvKeyParamSchema, zodValidationError),
      zValidator(
        "json",
        z
          .object({
            value: jsonValueSchema,
            lastModified: z.number().finite(),
            updatedAt: z.number().finite().optional(),
            deviceId: z.string().optional(),
            merge: z.boolean().optional(),
          })
          .passthrough(),
        zodValidationError,
      ),
      auth,
      rateLimit,
      async (c) => {
        const { key } = c.req.valid("param");
        const {
          value,
          lastModified,
          updatedAt,
          deviceId,
          merge = false,
        } = c.req.valid("json");
        if (!validKeys.includes(key)) {
          return c.json({ error: "invalid_key" }, 400);
        }
        const store = getUserStore(c);
        if (itemSyncEnabled && ITEM_SYNC_KEYS.includes(key as ItemSyncKey)) {
          const itemKey = key as ItemSyncKey;
          const validatedValue = legacyValueSchemas[itemKey].safeParse(value);
          if (!validatedValue.success) {
            return zodValidationError(validatedValue, c);
          }
          const result = await itemStore.applyLegacyWrite(
            c.var.user.userId,
            itemKey,
            validatedValue.data,
            updatedAt ?? lastModified,
            lastModified,
            merge,
          );
          if (result.changed) {
            await store.refreshShadow?.(c.var.user.userId, itemKey);
          }
          return c.json({ success: true });
        }
        await store.put(
          c.var.user.userId,
          key,
          {
            value: value as Prisma.JsonValue,
            lastModified,
            updatedAt,
            deviceId,
          },
          { merge },
        );
        return c.json({ success: true });
      },
    );
};
