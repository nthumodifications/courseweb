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
  resolveCourseItemsEnabled,
  type UserStore,
  type UserStorageMode,
} from "../storage/userStore";
import type { Prisma } from "@prisma/client";
import {
  PostgresCourseItemsStore,
  type CourseItemsStore,
} from "../storage/courseItemsStore";
import {
  jsonValueSchema,
  kvKeyParamSchema,
  MAX_REQUEST_BODY_BYTES,
  MAX_JSON_VALUE_BYTES,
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
  courseItemsStore?: CourseItemsStore;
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
  courseItemsStore = new PostgresCourseItemsStore(),
  userStore: injectedUserStore,
}: KvStorageDependencies = {}) => {
  const mode = resolveUserStorageMode(configuredMode);
  const courseItemsEnabled = resolveCourseItemsEnabled(mode);
  const courseItemOperationSchema = z.discriminatedUnion("type", [
    z.object({
      type: z.literal("put"),
      semester: courseItemIdSchema(12),
      courseId: courseItemIdSchema(128),
      position: z.number().int().min(0).max(100_000),
    }),
    z.object({
      type: z.literal("delete"),
      semester: courseItemIdSchema(12),
      courseId: courseItemIdSchema(128),
    }),
  ]);
  const courseItemPushSchema = z
    .object({
      baseRev: z.number().int().nonnegative().safe(),
      operations: z
        .array(courseItemOperationSchema)
        .max(1_000, "too_many_items"),
    })
    .superRefine((value, ctx) => {
      const seen = new Set<string>();
      for (const operation of value.operations) {
        const key = `${operation.semester}\u0000${operation.courseId}`;
        if (seen.has(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "duplicate_item_operation",
          });
          return;
        }
        seen.add(key);
      }
      const encoded = JSON.stringify(value);
      if (new TextEncoder().encode(encoded).byteLength > MAX_JSON_VALUE_BYTES) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "value_too_large",
        });
      }
    });
  const courseItemPullQuerySchema = z.object({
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
      "/items/courses/pull",
      zValidator("query", courseItemPullQuerySchema, zodValidationError),
      auth,
      rateLimit,
      async (c) => {
        if (!courseItemsEnabled) {
          return c.json({ error: "courses_item_sync_unavailable" }, 503);
        }
        const { sinceRev } = c.req.valid("query");
        const result = await courseItemsStore.pull(c.var.user.userId, sinceRev);
        if (result.changed) {
          await getUserStore(c).refreshShadow?.(c.var.user.userId, "courses");
        }
        return c.json({
          rev: result.rev,
          items: result.items,
          hasMore: result.hasMore,
        });
      },
    )
    .post(
      "/items/courses/push",
      zValidator("json", courseItemPushSchema, zodValidationError),
      auth,
      rateLimit,
      async (c) => {
        if (!courseItemsEnabled) {
          return c.json({ error: "courses_item_sync_unavailable" }, 503);
        }
        const { baseRev, operations } = c.req.valid("json");
        const result = await courseItemsStore.push(
          c.var.user.userId,
          baseRev,
          operations,
        );
        if (result.changed) {
          await getUserStore(c).refreshShadow?.(c.var.user.userId, "courses");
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
        if (key === "courses" && courseItemsEnabled) {
          const result = await courseItemsStore.applyLegacyWrite(
            c.var.user.userId,
            value,
            updatedAt ?? lastModified,
            lastModified,
            merge,
          );
          if (result.changed) {
            await store.refreshShadow?.(c.var.user.userId, key);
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
