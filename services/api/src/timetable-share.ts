import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import { auth } from "./utils/auth";
import { HTTPException } from "hono/http-exception";
import prismaClients from "./prisma/client";
import type { Bindings } from "./index";
import { rateLimitMiddleware } from "./utils/rate-limit";

// A share ID is 8 hex characters and an invite code 6 characters, and the two
// lookup routes below answer anyone who presents one. Without a limit they can
// be guessed at whatever rate the caller likes. The key is the caller's IP
// alone, so every code tried counts against the same budget.
const shareLookupRateLimit = rateLimitMiddleware({
  limiter: "SHARE_LOOKUP_RATE_LIMITER",
  errorMessage: "Too many requests. Please try again in a minute.",
});

function generateShareId(): string {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 8);
}

function generateInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  for (const b of bytes) code += chars[b % chars.length];
  return code;
}

const CourseNotesSchema = z.record(z.string());
const CustomTimetableSlotSchema = z.object({
  day: z.number().int().min(0).max(6),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
const CustomTimetableItemFields = {
  date: z.string().date().optional(),
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(80),
  shortCode: z.string().max(20).optional(),
  venue: z.string().max(80).optional(),
  note: z.string().max(200).optional(),
  color: z.string().max(32),
};
const ClockCustomTimetableItemSchema = z.object({
  ...CustomTimetableItemFields,
  slots: z
    .array(CustomTimetableSlotSchema)
    .min(1)
    .max(42)
    .refine(
      (slots) =>
        slots.every(({ start, end }) => {
          const toMinutes = (time: string) => {
            const [hours, minutes] = time.split(":").map(Number);
            return hours * 60 + minutes;
          };
          return toMinutes(end) > toMinutes(start);
        }),
      "Each custom timetable slot must end after it starts",
    ),
});
const LegacyCustomTimetableItemSchema = z.object({
  ...CustomTimetableItemFields,
  schedule: z
    .array(z.string().regex(/^(?:[MTWRFS][1-9abcdn])+$/))
    .min(1)
    .max(42),
});
const CustomTimetableItemSchema = z.union([
  ClockCustomTimetableItemSchema,
  LegacyCustomTimetableItemSchema,
]);
const CustomItemsSchema = z.record(z.array(CustomTimetableItemSchema));
const GradeContextSchema = z.record(
  z.object({
    grade: z.string().optional(),
    difficulty: z.number().min(1).max(5).optional(),
    attendance: z.string().optional(),
  }),
);

const CreateShareSchema = z.object({
  displayName: z.string().max(100).optional(),
  semesters: z.array(z.string().length(5)).min(1),
  courses: z.record(z.array(z.string())),
  customItems: CustomItemsSchema.optional().default({}),
  courseNotes: CourseNotesSchema.optional().default({}),
  visibility: z.enum(["link_only", "public"]).default("link_only"),
  isLive: z.boolean().default(false),
  isAnonymous: z.boolean().default(false),
  gradeContext: GradeContextSchema.optional(),
});

const UpdateShareSchema = z.object({
  displayName: z.string().max(100).optional(),
  courses: z.record(z.array(z.string())).optional(),
  customItems: CustomItemsSchema.optional(),
  courseNotes: CourseNotesSchema.optional(),
  visibility: z.enum(["link_only", "public"]).optional(),
  isLive: z.boolean().optional(),
  isAnonymous: z.boolean().optional(),
  gradeContext: GradeContextSchema.optional(),
});

type StoredShare = {
  semesters: string;
  courses: string;
  courseNotes: string;
};

const parseShareMetadata = (value: string) => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    parsed = {};
  }

  if (
    typeof parsed === "object" &&
    parsed !== null &&
    "courseNotes" in parsed &&
    typeof parsed.courseNotes === "object" &&
    parsed.courseNotes !== null
  ) {
    return {
      courseNotes: parsed.courseNotes as Record<string, string>,
      customItems:
        "customItems" in parsed && typeof parsed.customItems === "object"
          ? (parsed.customItems as z.infer<typeof CustomItemsSchema>)
          : {},
    };
  }

  return {
    courseNotes:
      typeof parsed === "object" && parsed !== null
        ? (parsed as Record<string, string>)
        : {},
    customItems: {},
  };
};

const serializeShareMetadata = (
  courseNotes: Record<string, string>,
  customItems: z.infer<typeof CustomItemsSchema>,
) => JSON.stringify({ courseNotes, customItems });

const withParsedShare = <T extends StoredShare>(share: T) => {
  const metadata = parseShareMetadata(share.courseNotes);
  return {
    ...share,
    semesters: JSON.parse(share.semesters) as string[],
    courses: JSON.parse(share.courses) as Record<string, string[]>,
    courseNotes: metadata.courseNotes,
    customItems: metadata.customItems,
  };
};

type StoredGroupMember = {
  userId: string;
  sharedTimetableId: string;
  label: string;
  joinedAt: string;
};

type StoredGroup = {
  createdBy: string;
  members: string;
};

/**
 * A share as shown to anyone other than its owner.
 *
 * `ownerId` is the owner's student ID. It stays on the server: a shared
 * timetable is identified to viewers by its display name only, which is the
 * whole point of `isAnonymous`.
 */
const toPublicShare = <
  T extends StoredShare & { ownerId: string; gradeContext: string | null },
>(
  share: T,
) => {
  const { ownerId: _ownerId, ...publicShare } = withParsedShare(share);
  return {
    ...publicShare,
    gradeContext: share.gradeContext ? JSON.parse(share.gradeContext) : null,
  };
};

/**
 * A group as shown to a viewer.
 *
 * Members and the creator are stored by student ID. Those never leave the
 * server; the viewer is told only which entry is their own and whether they
 * created the group. `sharedTimetableId` is unique per member, so clients use
 * it as the member key.
 */
const toPublicGroup = <T extends StoredGroup, S = never>(
  group: T,
  viewerId: string | undefined,
  shares?: S[],
) => {
  const { createdBy, members, ...publicGroup } = group;
  const storedMembers: StoredGroupMember[] = JSON.parse(members);
  return {
    ...publicGroup,
    isCreator: viewerId !== undefined && createdBy === viewerId,
    members: storedMembers.map(({ userId, ...member }, index) => ({
      ...member,
      isSelf: viewerId !== undefined && userId === viewerId,
      ...(shares ? { share: shares[index] } : {}),
    })),
  };
};

/**
 * Who is asking, on a route that also serves signed-out visitors.
 *
 * A missing, expired or otherwise unusable token means "anonymous", not an
 * error: the invite link must still open for someone who is not signed in.
 */
const optionalViewerId = async (c: Context<{ Bindings: Bindings }>) => {
  if (!c.req.header("Authorization")) return undefined;
  try {
    await auth()(c, async () => {});
    return c.get("user")?.sub;
  } catch {
    return undefined;
  }
};

const app = new Hono<{ Bindings: Bindings }>()

  // ── Public: get a shared timetable ──────────────────────────────────────────
  .get("/view/:id", shareLookupRateLimit, async (c) => {
    const { id } = c.req.param();
    const prisma = await prismaClients.fetch(c.env.DB);
    const share = await prisma.sharedTimetable.findFirst({
      where: { id, deletedAt: null },
    });
    if (!share) throw new HTTPException(404, { message: "Not found" });
    return c.json(toPublicShare(share));
  })

  // ── Public: community gallery ────────────────────────────────────────────────
  .get(
    "/public",
    zValidator(
      "query",
      z.object({
        semester: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(50).default(24),
        offset: z.coerce.number().int().min(0).max(10_000).default(0),
      }),
    ),
    async (c) => {
      const { semester, limit, offset } = c.req.valid("query");
      const prisma = await prismaClients.fetch(c.env.DB);

      const all = await prisma.sharedTimetable.findMany({
        where: { visibility: "public", deletedAt: null },
        orderBy: { updatedAt: "desc" },
        take: limit + 1,
        skip: offset,
      });

      const filtered = semester
        ? all.filter((s) => {
            const sems: string[] = JSON.parse(s.semesters);
            return sems.includes(semester);
          })
        : all;

      const hasMore = filtered.length > limit;
      const items = filtered.slice(0, limit).map(toPublicShare);

      return c.json({ items, hasMore });
    },
  )

  // ── Public: get group by invite code ─────────────────────────────────────────
  .get("/group/:code", shareLookupRateLimit, async (c) => {
    const { code } = c.req.param();
    const prisma = await prismaClients.fetch(c.env.DB);
    const group = await prisma.timetableGroup.findUnique({
      where: { inviteCode: code },
    });
    if (!group) throw new HTTPException(404, { message: "Group not found" });

    const members: StoredGroupMember[] = JSON.parse(group.members);

    // Resolve each member's share
    const shares = await Promise.all(
      members.map((m) =>
        prisma.sharedTimetable
          .findFirst({ where: { id: m.sharedTimetableId, deletedAt: null } })
          .then((s) => (s ? toPublicShare(s) : null)),
      ),
    );

    return c.json(toPublicGroup(group, await optionalViewerId(c), shares));
  })

  // ── Auth: list own shares ────────────────────────────────────────────────────
  .get("/", auth(["calendar"]), async (c) => {
    const userId = c.get("user").sub!;
    const prisma = await prismaClients.fetch(c.env.DB);
    const shares = await prisma.sharedTimetable.findMany({
      where: { ownerId: userId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
    });
    return c.json(
      shares.map((s) => ({
        ...withParsedShare(s),
        gradeContext: s.gradeContext ? JSON.parse(s.gradeContext) : null,
      })),
    );
  })

  // ── Auth: create share ───────────────────────────────────────────────────────
  .post(
    "/",
    auth(["calendar"]),
    zValidator("json", CreateShareSchema),
    async (c) => {
      const userId = c.get("user").sub!;
      const body = c.req.valid("json");
      const prisma = await prismaClients.fetch(c.env.DB);

      // Limit: 20 active shares per user
      const existing = await prisma.sharedTimetable.count({
        where: { ownerId: userId, deletedAt: null },
      });
      if (existing >= 20) {
        throw new HTTPException(400, {
          message: "Share limit reached (max 20)",
        });
      }

      const id = generateShareId();
      const share = await prisma.sharedTimetable.create({
        data: {
          id,
          ownerId: userId,
          displayName: body.displayName,
          semesters: JSON.stringify(body.semesters),
          courses: JSON.stringify(body.courses),
          // Keep the existing column and wrap its old object shape so this
          // feature needs no Prisma schema or database migration.
          courseNotes: serializeShareMetadata(
            body.courseNotes ?? {},
            body.customItems ?? {},
          ),
          visibility: body.visibility,
          isLive: body.isLive,
          isAnonymous: body.isAnonymous,
          gradeContext: body.gradeContext
            ? JSON.stringify(body.gradeContext)
            : null,
        },
      });

      return c.json(
        {
          ...withParsedShare(share),
          gradeContext: share.gradeContext
            ? JSON.parse(share.gradeContext)
            : null,
          shareUrl: `https://nthumods.com/zh/timetable/share/${share.id}`,
        },
        201,
      );
    },
  )

  // ── Auth: update share ───────────────────────────────────────────────────────
  .put(
    "/:id",
    auth(["calendar"]),
    zValidator("json", UpdateShareSchema),
    async (c) => {
      const userId = c.get("user").sub!;
      const { id } = c.req.param();
      const body = c.req.valid("json");
      const prisma = await prismaClients.fetch(c.env.DB);

      const existing = await prisma.sharedTimetable.findFirst({
        where: { id, ownerId: userId, deletedAt: null },
      });
      if (!existing) throw new HTTPException(404, { message: "Not found" });

      const existingMetadata = parseShareMetadata(existing.courseNotes);

      const updated = await prisma.sharedTimetable.update({
        where: { id },
        data: {
          ...(body.displayName !== undefined && {
            displayName: body.displayName,
          }),
          ...(body.courses !== undefined && {
            courses: JSON.stringify(body.courses),
          }),
          ...((body.courseNotes !== undefined ||
            body.customItems !== undefined) && {
            courseNotes: serializeShareMetadata(
              body.courseNotes ?? existingMetadata.courseNotes,
              body.customItems ?? existingMetadata.customItems,
            ),
          }),
          ...(body.visibility !== undefined && { visibility: body.visibility }),
          ...(body.isLive !== undefined && { isLive: body.isLive }),
          ...(body.isAnonymous !== undefined && {
            isAnonymous: body.isAnonymous,
          }),
          ...(body.gradeContext !== undefined && {
            gradeContext: JSON.stringify(body.gradeContext),
          }),
        },
      });

      return c.json({
        ...withParsedShare(updated),
        gradeContext: updated.gradeContext
          ? JSON.parse(updated.gradeContext)
          : null,
      });
    },
  )

  // ── Auth: delete share ───────────────────────────────────────────────────────
  .delete("/:id", auth(["calendar"]), async (c) => {
    const userId = c.get("user").sub!;
    const { id } = c.req.param();
    const prisma = await prismaClients.fetch(c.env.DB);

    const existing = await prisma.sharedTimetable.findFirst({
      where: { id, ownerId: userId, deletedAt: null },
    });
    if (!existing) throw new HTTPException(404, { message: "Not found" });

    await prisma.sharedTimetable.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    return c.json({ ok: true });
  })

  // ── Auth: list saved timetables ──────────────────────────────────────────────
  .get("/saved", auth(["calendar"]), async (c) => {
    const userId = c.get("user").sub!;
    const prisma = await prismaClients.fetch(c.env.DB);

    const saved = await prisma.savedTimetable.findMany({
      where: { viewerId: userId },
      orderBy: { addedAt: "desc" },
    });

    const withShares = await Promise.all(
      saved.map(async (s) => {
        const share = await prisma.sharedTimetable.findFirst({
          where: { id: s.sharedTimetableId, deletedAt: null },
        });
        return {
          ...s,
          savedCourses: s.savedCourses ? JSON.parse(s.savedCourses) : null,
          share: share ? toPublicShare(share) : null,
        };
      }),
    );

    return c.json(withShares);
  })

  // ── Auth: save a timetable ────────────────────────────────────────────────────
  .post(
    "/saved",
    auth(["calendar"]),
    zValidator(
      "json",
      z.object({
        sharedTimetableId: z.string().length(8),
        label: z.string().max(80).optional(),
        syncMode: z.enum(["live", "snapshot"]).default("live"),
      }),
    ),
    async (c) => {
      const userId = c.get("user").sub!;
      const { sharedTimetableId, label, syncMode } = c.req.valid("json");
      const prisma = await prismaClients.fetch(c.env.DB);

      const share = await prisma.sharedTimetable.findFirst({
        where: { id: sharedTimetableId, deletedAt: null },
      });
      if (!share) throw new HTTPException(404, { message: "Share not found" });
      if (share.ownerId === userId) {
        throw new HTTPException(400, { message: "Cannot save your own share" });
      }

      const id = crypto.randomUUID();
      const savedCourses = syncMode === "snapshot" ? share.courses : null;

      const saved = await prisma.savedTimetable.upsert({
        where: {
          viewerId_sharedTimetableId: { viewerId: userId, sharedTimetableId },
        },
        create: {
          id,
          viewerId: userId,
          sharedTimetableId,
          label: label ?? share.displayName ?? "Shared Timetable",
          syncMode,
          savedCourses,
        },
        update: {
          label: label ?? share.displayName ?? "Shared Timetable",
          syncMode,
          savedCourses: syncMode === "snapshot" ? share.courses : null,
        },
      });

      return c.json(saved, 201);
    },
  )

  // ── Auth: update last seen + label ─────────────────────────────────────────
  .patch(
    "/saved/:id",
    auth(["calendar"]),
    zValidator(
      "json",
      z.object({
        label: z.string().max(80).optional(),
        markSeen: z.boolean().optional(),
      }),
    ),
    async (c) => {
      const userId = c.get("user").sub!;
      const { id } = c.req.param();
      const { label, markSeen } = c.req.valid("json");
      const prisma = await prismaClients.fetch(c.env.DB);

      const existing = await prisma.savedTimetable.findFirst({
        where: { id, viewerId: userId },
      });
      if (!existing) throw new HTTPException(404, { message: "Not found" });

      const updated = await prisma.savedTimetable.update({
        where: { id },
        data: {
          ...(label !== undefined && { label }),
          ...(markSeen && { lastSeenAt: new Date() }),
        },
      });
      return c.json(updated);
    },
  )

  // ── Auth: unsave ──────────────────────────────────────────────────────────────
  .delete("/saved/:id", auth(["calendar"]), async (c) => {
    const userId = c.get("user").sub!;
    const { id } = c.req.param();
    const prisma = await prismaClients.fetch(c.env.DB);

    const existing = await prisma.savedTimetable.findFirst({
      where: { id, viewerId: userId },
    });
    if (!existing) throw new HTTPException(404, { message: "Not found" });

    await prisma.savedTimetable.delete({ where: { id } });
    return c.json({ ok: true });
  })

  // ── Auth: list groups I'm a member of ────────────────────────────────────────
  .get("/groups", auth(["calendar"]), async (c) => {
    const userId = c.get("user").sub!;
    const prisma = await prismaClients.fetch(c.env.DB);

    const allGroups = await prisma.timetableGroup.findMany({
      orderBy: { createdAt: "desc" },
    });

    const myGroups = allGroups.filter((g) => {
      const members: Array<{ userId: string }> = JSON.parse(g.members);
      return members.some((m) => m.userId === userId);
    });

    return c.json(myGroups.map((g) => toPublicGroup(g, userId)));
  })

  // ── Auth: delete group (creator only) ─────────────────────────────────────────
  .delete("/group/:code", auth(["calendar"]), async (c) => {
    const userId = c.get("user").sub!;
    const { code } = c.req.param();
    const prisma = await prismaClients.fetch(c.env.DB);

    const group = await prisma.timetableGroup.findUnique({
      where: { inviteCode: code },
    });
    if (!group) throw new HTTPException(404, { message: "Group not found" });
    if (group.createdBy !== userId)
      throw new HTTPException(403, {
        message: "Only the creator can delete this group",
      });

    await prisma.timetableGroup.delete({ where: { id: group.id } });
    return c.json({ ok: true });
  })

  // ── Auth: create group ────────────────────────────────────────────────────────
  .post(
    "/group",
    auth(["calendar"]),
    zValidator(
      "json",
      z.object({
        name: z.string().min(1).max(80),
        semester: z.string().length(5),
        sharedTimetableId: z.string().length(8).optional(),
        creatorLabel: z.string().max(60).optional(),
      }),
    ),
    async (c) => {
      const userId = c.get("user").sub!;
      const { name, semester, sharedTimetableId, creatorLabel } =
        c.req.valid("json");
      const prisma = await prismaClients.fetch(c.env.DB);

      // Verify share belongs to user if provided
      if (sharedTimetableId) {
        const share = await prisma.sharedTimetable.findFirst({
          where: { id: sharedTimetableId, ownerId: userId, deletedAt: null },
        });
        if (!share)
          throw new HTTPException(404, { message: "Share not found" });
      }

      const id = crypto.randomUUID();
      const inviteCode = generateInviteCode();
      const initialMembers = sharedTimetableId
        ? JSON.stringify([
            {
              userId,
              sharedTimetableId,
              label: creatorLabel ?? "Creator",
              joinedAt: new Date().toISOString(),
            },
          ])
        : JSON.stringify([]);

      const group = await prisma.timetableGroup.create({
        data: {
          id,
          name,
          inviteCode,
          semester,
          createdBy: userId,
          members: initialMembers,
        },
      });

      return c.json(toPublicGroup(group, userId), 201);
    },
  )

  // ── Auth: join group ──────────────────────────────────────────────────────────
  .post(
    "/group/:code/join",
    auth(["calendar"]),
    zValidator(
      "json",
      z.object({
        sharedTimetableId: z.string().length(8),
        label: z.string().max(80).optional(),
      }),
    ),
    async (c) => {
      const userId = c.get("user").sub!;
      const { code } = c.req.param();
      const { sharedTimetableId, label } = c.req.valid("json");
      const prisma = await prismaClients.fetch(c.env.DB);

      const group = await prisma.timetableGroup.findUnique({
        where: { inviteCode: code },
      });
      if (!group) throw new HTTPException(404, { message: "Group not found" });

      const share = await prisma.sharedTimetable.findFirst({
        where: { id: sharedTimetableId, ownerId: userId, deletedAt: null },
      });
      if (!share) throw new HTTPException(404, { message: "Share not found" });

      const members: Array<{
        userId: string;
        sharedTimetableId: string;
        label: string;
        joinedAt: string;
      }> = JSON.parse(group.members);

      if (members.some((m) => m.userId === userId)) {
        // Update existing member's share
        const idx = members.findIndex((m) => m.userId === userId);
        members[idx] = {
          ...members[idx],
          sharedTimetableId,
          label: label ?? members[idx].label,
        };
      } else {
        members.push({
          userId,
          sharedTimetableId,
          label: label ?? "Member",
          joinedAt: new Date().toISOString(),
        });
      }

      const updated = await prisma.timetableGroup.update({
        where: { id: group.id },
        data: { members: JSON.stringify(members) },
      });

      return c.json(toPublicGroup(updated, userId));
    },
  )

  // ── Auth: leave group ─────────────────────────────────────────────────────────
  .delete("/group/:code/leave", auth(["calendar"]), async (c) => {
    const userId = c.get("user").sub!;
    const { code } = c.req.param();
    const prisma = await prismaClients.fetch(c.env.DB);

    const group = await prisma.timetableGroup.findUnique({
      where: { inviteCode: code },
    });
    if (!group) throw new HTTPException(404, { message: "Group not found" });

    const members: Array<{ userId: string }> = JSON.parse(group.members);
    const updated = await prisma.timetableGroup.update({
      where: { id: group.id },
      data: {
        members: JSON.stringify(members.filter((m) => m.userId !== userId)),
      },
    });

    return c.json(toPublicGroup(updated, userId));
  });

export default app;
