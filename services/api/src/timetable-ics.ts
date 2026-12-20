import { Hono, type Context } from "hono";
import { env } from "hono/adapter";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import supabase_server from "./config/supabase_server";
import { fetchAcademicCalendarEvents, getNoClassDates } from "./aca-calendar";
import { readMergedSemesterInfo } from "./scheduled/semester-dates";
import type { D1Database } from "@cloudflare/workers-types";
import { semesterInfo as SEMESTER_INFO } from "./semester-info";

export { SEMESTER_INFO };

export const SCHEDULE_TIME_SLOTS = [
  { time: "1", start: "08:00", end: "08:50" },
  { time: "2", start: "09:00", end: "09:50" },
  { time: "3", start: "10:10", end: "11:00" },
  { time: "4", start: "11:10", end: "12:00" },
  { time: "n", start: "12:10", end: "13:00" },
  { time: "5", start: "13:20", end: "14:10" },
  { time: "6", start: "14:20", end: "15:10" },
  { time: "7", start: "15:30", end: "16:20" },
  { time: "8", start: "16:30", end: "17:20" },
  { time: "9", start: "17:30", end: "18:20" },
  { time: "a", start: "18:30", end: "19:20" },
  { time: "b", start: "19:30", end: "20:20" },
  { time: "c", start: "20:30", end: "21:20" },
  { time: "d", start: "21:30", end: "22:20" },
] as const;

const SLOT_INDEX: Record<string, number> = Object.fromEntries(
  SCHEDULE_TIME_SLOTS.map((s, i) => [s.time, i]),
);

export type CourseRow = {
  raw_id: string;
  name_zh: string | null;
  name_en: string | null;
  times: string[] | null;
  venues: string[] | null;
  teacher_zh: string[] | null;
  teacher_en: string[] | null;
};

const COURSE_QUERY_CHUNK_SIZE = 100;

const DAYS = "MTWRFSU";
type TaSelection = Map<string, Set<string>>;

// Plain IDs cover the whole course. A colon restricts the mark to listed periods.
export function parseTaSelection(
  value: string | undefined,
  courseIds: readonly string[],
) {
  const result: TaSelection = new Map();
  if (value === undefined) return result;
  const allowed = new Set(courseIds);
  for (const entry of value.split(",")) {
    const [id, list, ...extra] = entry.split(":");
    if (
      !id ||
      id.length > 100 ||
      !/^[A-Za-z0-9 _-]+$/.test(id) ||
      !allowed.has(id) ||
      result.has(id) ||
      extra.length
    )
      return null;
    const slots = new Set<string>();
    for (const code of list?.split(".") ?? []) {
      if (
        code.length !== 2 ||
        !DAYS.includes(code.charAt(0)) ||
        !Object.hasOwn(SLOT_INDEX, code.charAt(1)) ||
        slots.has(code)
      )
        return null;
      slots.add(code);
    }
    result.set(id, slots);
  }
  return result;
}

type TimeslotEvent = {
  course: CourseRow;
  venue: string;
  dayOfWeek: number; // 0=Mon … 5=Sat (MTWRFS)
  startTime: number; // index into SCHEDULE_TIME_SLOTS
  endTime: number;
};

/** Parse a course's times strings into discrete calendar timeslot events. */
export function courseToEvents(
  course: CourseRow,
  selected?: ReadonlySet<string>,
): TimeslotEvent[] {
  const events: TimeslotEvent[] = [];
  if (!course.times) return events;

  course.times.forEach((timeStr, venueIndex) => {
    if (!timeStr.trim()) return;
    // Each 2-char chunk is "<day><slot>", e.g. "M1", "T3", "Ra"
    const slots = timeStr
      .replace(/\s/g, "")
      .match(/.{1,2}/g)
      ?.map((chunk) => ({
        day: chunk[0] as string,
        time: chunk[1] as string,
      }));
    if (!slots) return;

    // Group consecutive slots on the same day into single events
    const groups: { day: string; time: string }[][] = [];
    for (const slot of slots) {
      const last = groups.at(-1);
      const lastSlot = last?.at(-1);
      if (
        last &&
        lastSlot &&
        lastSlot.day === slot.day &&
        selected?.has(lastSlot.day + lastSlot.time) ===
          selected?.has(slot.day + slot.time) &&
        SLOT_INDEX[lastSlot.time] !== undefined &&
        SLOT_INDEX[slot.time] !== undefined &&
        SLOT_INDEX[lastSlot.time]! + 1 === SLOT_INDEX[slot.time]
      ) {
        last.push(slot);
      } else {
        groups.push([slot]);
      }
    }

    for (const group of groups) {
      const indices = group.map((s) => SLOT_INDEX[s.time] ?? -1);
      const startTime = Math.min(...indices);
      const endTime = Math.max(...indices);
      if (startTime < 0 || endTime < 0) continue;
      const firstDay = group[0];
      if (!firstDay) continue;
      events.push({
        course,
        venue: course.venues?.[venueIndex] ?? "",
        dayOfWeek: DAYS.indexOf(firstDay.day),
        startTime,
        endTime,
      });
    }
  });

  return events;
}
// ─────────────────────────────────────────────────────────────────────────────

export const CALENDAR_HEADERS = {
  "Content-Type": "text/calendar; charset=utf-8",
  "Content-Disposition": "attachment; filename=timetable.ics",
  "Cache-Control": "public, max-age=300, s-maxage=300",
  Vary: "Accept-Encoding",
};

const CALENDAR_METADATA = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//NTHUMods//Timetable//EN",
  "CALSCALE:GREGORIAN",
  "METHOD:PUBLISH",
  "X-WR-CALNAME:NTHUMods",
  "REFRESH-INTERVAL;VALUE=DURATION:PT5M",
  "X-PUBLISHED-TTL:PT5M",
];

export const EMPTY_CALENDAR =
  [...CALENDAR_METADATA, "END:VCALENDAR"].join("\r\n") + "\r\n";

const CALENDAR_REFRESH_MS = 5 * 60 * 1000;
const ACADEMIC_CALENDAR_TIMEOUT_MS = 3_000;
const ACADEMIC_CALENDAR_CACHE_TTL_MS = 4 * 60 * 60 * 1000;

type AcademicCalendarCacheEntry = {
  expiresAt: number;
  noClassDates: Set<string>;
  hasSuccessfulData: boolean;
};

const academicCalendarCache = new Map<string, AcademicCalendarCacheEntry>();
const missingAcademicCalendarKeyLogged = new Set<string>();
const ACADEMIC_CALENDAR_FAILURE_RETRY_MS = 5 * 60 * 1000;

const dateOnly = (date: Date): string => date.toISOString().slice(0, 10);

async function getSemesterNoClassDates(
  semester: string,
  semObj: { id: string; begins: Date; ends: Date },
  apiKey: string | undefined,
): Promise<Set<string>> {
  if (!apiKey) {
    if (!missingAcademicCalendarKeyLogged.has(semester)) {
      missingAcademicCalendarKeyLogged.add(semester);
      console.error(
        `[timetable-ics] Academic calendar unavailable for semester ${semObj.id}; serving feed without EXDATEs`,
      );
    }
    return new Set();
  }

  const now = Date.now();
  const cached = academicCalendarCache.get(semester);
  if (cached && cached.expiresAt > now) return cached.noClassDates;

  try {
    const events = await fetchAcademicCalendarEvents(
      semObj.begins,
      semObj.ends,
      apiKey,
      ACADEMIC_CALENDAR_TIMEOUT_MS,
    );
    const noClassDates = getNoClassDates(events, {
      start: dateOnly(semObj.begins),
      end: dateOnly(semObj.ends),
    });
    academicCalendarCache.set(semester, {
      expiresAt: now + ACADEMIC_CALENDAR_CACHE_TTL_MS,
      noClassDates,
      hasSuccessfulData: true,
    });
    missingAcademicCalendarKeyLogged.delete(semester);
    return noClassDates;
  } catch (error) {
    academicCalendarCache.set(semester, {
      expiresAt: now + ACADEMIC_CALENDAR_FAILURE_RETRY_MS,
      noClassDates: cached?.hasSuccessfulData ? cached.noClassDates : new Set(),
      hasSuccessfulData: cached?.hasSuccessfulData ?? false,
    });
    if (!missingAcademicCalendarKeyLogged.has(semester)) {
      missingAcademicCalendarKeyLogged.add(semester);
      console.error(
        `[timetable-ics] Academic calendar unavailable for semester ${semObj.id}; serving feed without EXDATEs`,
        error,
      );
    }
    return cached?.hasSuccessfulData ? cached.noClassDates : new Set();
  }
}

const stableFeedTimestamp = (now: Date) =>
  new Date(
    Math.floor(now.getTime() / CALENDAR_REFRESH_MS) * CALENDAR_REFRESH_MS,
  );

const getEtag = async (body: string) => {
  // Weak because DTSTAMP is excluded so unchanged timetable identity stays stable.
  const identity = body.replace(/^DTSTAMP:[^\r\n]*\r\n/gm, "");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(identity),
  );
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `W/"${hex}"`;
};

const matchesIfNoneMatch = (value: string | undefined, etag: string) =>
  value?.split(",").some((candidate) => {
    const trimmed = candidate.trim();
    return (
      trimmed === "*" ||
      trimmed.replace(/^W\//i, "") === etag.replace(/^W\//i, "")
    );
  }) ?? false;

const calendarResponse = async (c: Context, body: string) => {
  const etag = await getEtag(body);
  const headers = new Headers(CALENDAR_HEADERS);
  headers.set("ETag", etag);
  const ifNoneMatch = c.req.header("If-None-Match");
  if (matchesIfNoneMatch(ifNoneMatch, etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { status: 200, headers });
};

export function pad(i: number): string {
  return i < 10 ? `0${i}` : `${i}`;
}

export function formatDateTime(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

// Asia/Taipei is always UTC+8 (no DST)
export function taipeiTimeToUtc(timeStr: string): {
  hours: number;
  minutes: number;
} {
  const [h, m] = timeStr.split(":").map(Number);
  return { hours: ((h ?? 0) - 8 + 24) % 24, minutes: m ?? 0 };
}

export function escapeIcsText(text: string): string {
  return text
    .replaceAll("\\", String.raw`\\`)
    .replaceAll(";", String.raw`\;`)
    .replaceAll(",", String.raw`\,`)
    .replaceAll("\n", String.raw`\n`);
}

/** Fold long lines per RFC 5545 §3.1 (max 75 octets per line).
 *  Counts UTF-8 byte length so multi-byte characters (CJK, etc.) are
 *  accounted for correctly, and never splits inside a surrogate pair. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(line);
  const MAX = 75;
  if (bytes.length <= MAX) return line;

  const parts: string[] = [];
  let offset = 0; // byte offset into `bytes`
  let isFirst = true;

  while (offset < bytes.length) {
    // First physical line: up to MAX octets.
    // Continuation lines: leading SPACE counts as 1 octet, so content ≤ MAX-1.
    const limit = isFirst ? MAX : MAX - 1;
    let end = Math.min(offset + limit, bytes.length);

    // Don't cut in the middle of a multi-byte UTF-8 sequence.
    // UTF-8 continuation bytes match 0b10xxxxxx (0x80..0xBF).
    while (end > offset && (bytes[end]! & 0xc0) === 0x80) {
      end--;
    }

    const chunk = new TextDecoder().decode(bytes.slice(offset, end));
    parts.push(isFirst ? chunk : " " + chunk);
    offset = end;
    isFirst = false;
  }

  return parts.join("\r\n");
}

// Find the first occurrence of targetDayOfWeek on or after startDate (UTC).
// targetDayOfWeek is MTWRFS-indexed (0=Mon…5=Sat). startDate is already
// adjusted to UTC-midnight-minus-8h so getUTCDay() is one day before the
// Taipei calendar date, matching fromZonedTime(date, "Asia/Taipei") behaviour.
export function firstOccurrence(
  startDate: Date,
  targetDayOfWeek: number,
): Date {
  const jsDow = targetDayOfWeek + 1; // convert MTWRFS index to JS 1=Mon…6=Sat
  const daysToAdd = (7 + jsDow - startDate.getUTCDay()) % 7;
  const d = new Date(startDate);
  d.setUTCDate(d.getUTCDate() + daysToAdd);
  return d;
}

/**
 * Pure function that generates an ICS calendar string from course data and
 * semester information. Extracted from the route handler for testability.
 *
 * @param courses  Array of course rows from the database.
 * @param semObj   Semester descriptor with begin/end dates.
 * @returns A fully-formed iCalendar string (RFC 5545 compliant).
 */
export function generateTimetableIcs(
  courses: CourseRow[],
  semObj: { begins: Date; ends: Date },
  noClassDates?: Iterable<string>,
  generatedAt = new Date(),
  taSelection: TaSelection = new Map(),
): string {
  // semObj.begins = new Date(year, month, day) — UTC midnight in a UTC runtime.
  // Subtract 8h to get the UTC equivalent of Taipei midnight, identical to
  // fromZonedTime(semObj.begins, "Asia/Taipei") in the original Next.js route.
  const semStart = new Date(semObj.begins.getTime() - 8 * 60 * 60 * 1000);
  const semEnd = new Date(semObj.ends.getTime() - 8 * 60 * 60 * 1000);
  const dayAbbr = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
  const excludedDates = new Set(noClassDates ?? []);

  const eventBlocks: string[] = [];
  for (const row of courses) {
    const selected = taSelection.get(row.raw_id);
    for (const ev of courseToEvents(row, selected)) {
      const startSlot = SCHEDULE_TIME_SLOTS[ev.startTime];
      const endSlot = SCHEDULE_TIME_SLOTS[ev.endTime];
      if (!startSlot || !endSlot) continue;

      const startUtc = taipeiTimeToUtc(startSlot.start);
      const endUtc = taipeiTimeToUtc(endSlot.end);
      const day = dayAbbr[ev.dayOfWeek];

      const occ = firstOccurrence(semStart, ev.dayOfWeek);
      const dtStart = new Date(occ);
      dtStart.setUTCHours(startUtc.hours, startUtc.minutes, 0, 0);
      const dtEnd = new Date(occ);
      dtEnd.setUTCHours(endUtc.hours, endUtc.minutes, 0, 0);

      const exdates: string[] = [];
      for (
        let occurrence = new Date(occ);
        occurrence <= semEnd;
        occurrence.setUTCDate(occurrence.getUTCDate() + 7)
      ) {
        const taipeiDate = occurrence.toISOString().slice(0, 10);
        if (!excludedDates.has(taipeiDate)) continue;

        const excludedStart = new Date(occurrence);
        excludedStart.setUTCHours(startUtc.hours, startUtc.minutes, 0, 0);
        exdates.push(`EXDATE:${formatDateTime(excludedStart)}`);
      }

      const isTa =
        selected &&
        (!selected.size ||
          selected.has(DAYS.charAt(ev.dayOfWeek) + startSlot.time));
      const title = row.name_zh ?? row.name_en ?? "Course";
      const desc = [
        row.name_en,
        row.teacher_zh?.join(", "),
        row.teacher_en?.join(", "),
        `https://nthumods.com/courses/${encodeURIComponent(row.raw_id)}`,
      ]
        .filter((s): s is string => Boolean(s))
        .map(escapeIcsText)
        .join(String.raw`\n`);

      // UID and DTSTAMP are REQUIRED per RFC 5545 §3.6.1
      const uid = `${row.raw_id}-${ev.dayOfWeek}-${ev.startTime}@nthumods.com`;
      const dtstamp = formatDateTime(generatedAt);

      eventBlocks.push(
        [
          "BEGIN:VEVENT",
          `UID:${uid}`,
          `DTSTAMP:${dtstamp}`,
          `DTSTART:${formatDateTime(dtStart)}`,
          `DTEND:${formatDateTime(dtEnd)}`,
          `RRULE:FREQ=WEEKLY;BYDAY=${day};INTERVAL=1;UNTIL=${formatDateTime(semEnd)}`,
          ...exdates.map(foldLine),
          foldLine(`SUMMARY:${isTa ? "(TA) " : ""}${escapeIcsText(title)}`),
          foldLine(`DESCRIPTION:${desc}`),
          foldLine(`LOCATION:${escapeIcsText(ev.venue)}`),
          "END:VEVENT",
        ].join("\r\n"),
      );
    }
  }

  if (eventBlocks.length === 0) {
    return EMPTY_CALENDAR;
  }

  return (
    [...CALENDAR_METADATA, ...eventBlocks, "END:VCALENDAR"].join("\r\n") +
    "\r\n"
  );
}

const appHandler = new Hono().on(
  ["GET", "HEAD"],
  "/calendar.ics",
  zValidator(
    "query",
    z.object({
      semester: z.string(),
      theme: z.string().optional(),
    }),
  ),
  async (c) => {
    const { semester } = c.req.valid("query");
    const db = (c.env as { DB?: D1Database } | undefined)?.DB;
    const semesters = await readMergedSemesterInfo(db);
    const semObj = semesters.find((s) => s.id === semester);
    // Courses are passed as a comma-separated value under the dynamic key
    // "semester_<id>" (e.g. semester_11420=course1,course2,...)
    const readIds = (key: string) =>
      c.req.query(`${key}_${semester}`)?.split(",").filter(Boolean) ?? [];
    const courseIds = readIds("semester");
    const taParams = c.req.queries(`ta_${semester}`);
    const taSelection = parseTaSelection(taParams?.[0], courseIds);
    if (!taSelection || (taParams?.length ?? 0) > 1)
      return c.text("Bad Request: invalid TA selection", 400);

    if (!semObj) {
      // Never echo the raw query value into the log or the response.
      const shown = /^\d{5}$/.test(semester) ? semester : "invalid";
      const message = `Bad Request: unsupported semester "${shown}"; no calendar generated`;
      console.error(`[timetable-ics] ${message}`);
      return new Response(message, {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    if (courseIds.length === 0) {
      return new Response("Bad Request: missing semester or course ids", {
        status: 400,
      });
    }

    if (courseIds.some((id) => id.length > 100)) {
      return new Response("Bad Request: too many or oversized course ids", {
        status: 400,
      });
    }

    try {
      const supabase = supabase_server(c);
      const data: CourseRow[] = [];
      const uniqueCourseIds = [...new Set(courseIds)];

      for (
        let index = 0;
        index < uniqueCourseIds.length;
        index += COURSE_QUERY_CHUNK_SIZE
      ) {
        const { data: chunkData, error } = await supabase
          .from("courses")
          .select(
            "raw_id, name_zh, name_en, times, venues, teacher_zh, teacher_en",
          )
          .in(
            "raw_id",
            uniqueCourseIds.slice(index, index + COURSE_QUERY_CHUNK_SIZE),
          );

        if (error || !chunkData) {
          if (error)
            console.error("Supabase error fetching courses for ICS:", error);
          return calendarResponse(c, EMPTY_CALENDAR);
        }

        data.push(...(chunkData as CourseRow[]));
      }

      if (data.length === 0) {
        return calendarResponse(c, EMPTY_CALENDAR);
      }

      const { CALENDAR_API_KEY } = env<{ CALENDAR_API_KEY?: string }>(c);
      const noClassDates = await getSemesterNoClassDates(
        semester,
        semObj,
        CALENDAR_API_KEY,
      );
      const icsContent = generateTimetableIcs(
        data,
        semObj,
        noClassDates,
        stableFeedTimestamp(new Date()),
        taSelection,
      );

      return calendarResponse(c, icsContent);
    } catch (e) {
      console.error("Error generating timetable ICS:", e);
      return calendarResponse(c, EMPTY_CALENDAR);
    }
  },
);

const app = appHandler;

export default app;
