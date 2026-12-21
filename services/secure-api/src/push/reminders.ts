import { Prisma, type PushSubscription } from "@prisma/client";
import prisma from "../client";
import {
  DEFAULT_TIMETABLE_API_URL,
  getSemesterInfo,
  normalizeStoredCourses,
} from "../api/calendar";
import { getFirebaseAdminFromProcessEnv } from "../config/firebase_admin";
import { resolveUserStorageMode, storageRef } from "../storage/userStore";
import { tableSql } from "../db/table";
import { withTimeout } from "./courseChanges";
import {
  dateParts,
  DELIVERY_CONCURRENCY,
  languageOf,
  leasedNotifier,
  runWithConcurrency,
  SUBSCRIPTION_PAGE_SIZE,
} from "./notifier";
import { dueReminders, sessionsForDay, type Course } from "./sessions";
import { sendPush } from "./sender";

const storageKeys = [
  "courses",
  "timetable_display_preferences",
  "timetable_custom_items",
];
async function readStorage(users: string[]) {
  const mode = resolveUserStorageMode();
  if (mode === "postgres" || mode === "postgres-primary") {
    return prisma.userStorage.findMany({
      where: { userId: { in: users }, key: { in: storageKeys } },
      select: { userId: true, key: true, value: true },
    });
  }
  const { adminFirestore: db } = getFirebaseAdminFromProcessEnv();
  const docs = await withTimeout(
    db.getAll(
      ...users.flatMap((user) =>
        storageKeys.map((key) => storageRef(db, user, key)),
      ),
    ),
  );
  return docs.map((doc) => ({
    userId: doc.ref.parent.parent!.id,
    key: doc.id,
    value: doc.get("value") as unknown,
  }));
}

async function loadSessions(users: string[], semester: string, day: number) {
  const records = new Map(
    users.map((user) => [user, new Map<string, unknown>()]),
  );
  for (const { userId, key, value } of await readStorage(users))
    records.get(userId)?.set(key, value);
  const ids = new Map(
    Array.from(records, ([user, row]) => [
      user,
      normalizeStoredCourses(row.get("courses"))[semester] ?? [],
    ]),
  );
  const unique = [...new Set([...ids.values()].flat())];
  const courses = new Map<string, Course>();
  if (unique.length) {
    const { default: db } = await import("../config/supabase");
    for (let i = 0; i < unique.length; i += 100) {
      const { data, error } = await withTimeout(
        db
          .from("courses")
          .select("raw_id,name_zh,name_en,times,venues")
          .in("raw_id", unique.slice(i, i + 100)),
      );
      if (error) throw new Error(error.message);
      for (const course of data) courses.set(course.raw_id, course);
    }
  }
  return new Map(
    Array.from(records, ([user, row]) => {
      const items = row.get("timetable_custom_items") as
        | Record<string, unknown>
        | undefined;
      const list = [...new Set(ids.get(user))].flatMap(
        (id) => courses.get(id) ?? [],
      );
      return [
        user,
        sessionsForDay(
          day,
          list,
          row.get("timetable_display_preferences"),
          items?.[semester],
        ),
      ];
    }),
  );
}

export function teachingSemester(
  date: string,
  semesters: Awaited<ReturnType<typeof getSemesterInfo>>,
  excluded: string[],
) {
  if (excluded.includes(date)) return;
  // Semester boundaries are local calendar midnights in the calendar parser.
  const today = new Date(date + "T00:00:00");
  return semesters.find((s) => s.begins <= today && today <= s.ends)?.id;
}

async function readCalendar(date: string) {
  const base = process.env["COURSEWEB_API_URL"] || DEFAULT_TIMETABLE_API_URL;
  const url = new URL("/acacalendar", base);
  const tomorrow = new Date(date);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  url.search = new URLSearchParams({
    start: date,
    end: tomorrow.toISOString().slice(0, 10),
    noClassDates: "true",
  }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Class calendar unavailable");
  const dates: unknown = await response.json();
  if (!Array.isArray(dates) || !dates.every((d) => typeof d === "string"))
    throw new Error("Invalid no-class dates");
  return teachingSemester(date, await getSemesterInfo(base), dates);
}

// Claim before delivery. PostgreSQL rechecks the predicate after waiting on
// another writer. The first claim each Taipei day replaces yesterday's keys.
async function claim(sub: PushSubscription, date: string, key: string) {
  return prisma.$executeRaw(Prisma.sql`
 UPDATE ${tableSql("push_subscriptions")}
 SET "reminderDate"=${date},
 "reminderKeys"=CASE WHEN "reminderDate"=${date} THEN array_append("reminderKeys",${key}) ELSE ARRAY[${key}]::text[] END
 WHERE "id"=${sub.id} AND "userId"=${sub.userId} AND "lastSeenAt"=${sub.lastSeenAt}
 AND ("reminderDate" IS NULL OR "reminderDate"<${date}
 OR ("reminderDate"=${date} AND NOT (${key}=ANY("reminderKeys"))))
 `);
}

export async function deliver(
  sub: PushSubscription,
  sessions: ReturnType<typeof sessionsForDay>,
  date: string,
  minute: number,
  reserve = claim,
  send = sendPush,
) {
  for (const { key, payload } of dueReminders(sessions, minute, {
    ...sub,
    language: languageOf(sub.language),
  })) {
    if (await reserve(sub, date, key)) await send(sub, payload, { ttl: 60 });
  }
}

const SESSIONS_TTL_MS = 5 * 60 * 1000;

export function startClassReminders() {
  let cachedDate = "";
  let semester: string | undefined;
  let refreshAt = 0;
  // Timetables change during the day (adds, drops, TA times); reload each
  // user's sessions at least this often instead of once per day.
  let sessionsRefreshAt = 0;
  const cache = new Map<string, ReturnType<typeof sessionsForDay>>();
  const notifier = leasedNotifier(prisma, 2, 55, async () => {
    const now = new Date();
    const { date, hour, minute } = dateParts(now);
    const deadline = Math.min(
      now.getTime() + 55000,
      (Math.floor(now.getTime() / 60000) + 1) * 60000,
    );
    const day = (new Date(date).getUTCDay() + 6) % 7;
    let after = "";
    while (Date.now() < deadline) {
      const subscriptions = await prisma.pushSubscription.findMany({
        where: {
          id: { gt: after },
          OR: [
            { classReminderMinutes: { not: null } },
            { classEndReminder: true },
          ],
        },
        orderBy: { id: "asc" },
        take: SUBSCRIPTION_PAGE_SIZE,
      });
      if (!subscriptions.length) return;
      if (cachedDate !== date || Date.now() >= refreshAt) {
        const current = await readCalendar(date);
        if (date !== cachedDate || current !== semester) cache.clear();
        cachedDate = date;
        semester = current;
        refreshAt = Date.now() + 3600000;
      }
      if (!semester) return;
      if (Date.now() >= sessionsRefreshAt) {
        cache.clear();
        sessionsRefreshAt = Date.now() + SESSIONS_TTL_MS;
      }
      const missing = [...new Set(subscriptions.map((s) => s.userId))].filter(
        (user) => !cache.has(user),
      );
      for (let i = 0; i < missing.length; i += 100) {
        if (Date.now() >= deadline) return;
        const loaded = await loadSessions(
          missing.slice(i, i + 100),
          semester,
          day,
        );
        for (const [user, sessions] of loaded) cache.set(user, sessions);
      }
      await runWithConcurrency(
        subscriptions,
        DELIVERY_CONCURRENCY,
        () => Date.now() < deadline,
        async (sub) => {
          try {
            await deliver(
              sub,
              cache.get(sub.userId) ?? [],
              date,
              hour * 60 + minute,
            );
          } catch (error) {
            console.error("Class reminder delivery failed", error);
          }
        },
      );
      if (subscriptions.length < SUBSCRIPTION_PAGE_SIZE) return;
      after = subscriptions.at(-1)!.id;
    }
  });
  const tick = () =>
    void notifier
      .run()
      .catch((error) => console.error("Class reminder tick failed", error));
  // Re-align after event-loop delays so a late interval cannot drift into
  // the following minute. An immediate startup tick covers mid-minute restarts.
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    tick();
    timer = setTimeout(schedule, 60000 - (Date.now() % 60000));
  };
  schedule();
  return () => clearTimeout(timer);
}
