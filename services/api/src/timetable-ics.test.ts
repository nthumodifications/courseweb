import { describe, it, expect, spyOn, mock, setSystemTime } from "bun:test";
import { semesterInfo as canonicalSemesterInfo } from "../../../packages/shared/src/constants/semester";
import { createSupabaseServerMock } from "./test-helpers/module-mocks";

const queriedCourseIds: string[][] = [];

mock.module("./config/supabase_server", () =>
  createSupabaseServerMock(() => ({
    from: () => ({
      select: () => ({
        in: mock(async (_column: string, ids: string[]) => {
          queriedCourseIds.push(ids);
          return {
            data: ids.map((raw_id) => ({
              raw_id,
              name_zh: null,
              name_en: raw_id,
              times: raw_id === "mixed" ? ["M7M8R6"] : ["M1"],
              venues: ["Room 101"],
              teacher_zh: [],
              teacher_en: [],
            })),
            error: null,
          };
        }),
      }),
    }),
  })),
);

const { default: timetableIcsApp } = await import("./timetable-ics");
import {
  parseTaSelection,
  generateTimetableIcs,
  courseToEvents,
  escapeIcsText,
  foldLine,
  formatDateTime,
  taipeiTimeToUtc,
  firstOccurrence,
  pad,
  EMPTY_CALENDAR,
  CALENDAR_HEADERS,
  SCHEDULE_TIME_SLOTS,
  SEMESTER_INFO,
  type CourseRow,
} from "./timetable-ics";

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Unfold continuation lines (RFC 5545 §3.1) so every logical line is one string. */
function unfold(ics: string): string {
  return ics.replace(/\r\n[ \t]/g, "");
}

/** Split an ICS string into logical (unfolded) lines. */
function icsLines(ics: string): string[] {
  return unfold(ics)
    .split("\r\n")
    .filter((l) => l.length > 0);
}

/** Extract all VEVENT blocks as arrays of property lines. */
function extractVEvents(ics: string): string[][] {
  const lines = icsLines(ics);
  const events: string[][] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = [];
    } else if (line === "END:VEVENT") {
      if (current) events.push(current);
      current = null;
    } else if (current) {
      current.push(line);
    }
  }
  return events;
}

/** Extract complete raw VEVENT blocks, retaining RFC 5545 line folding. */
function extractVEventBlocks(ics: string): string[] {
  return Array.from(
    ics.matchAll(/BEGIN:VEVENT\r\n[\s\S]*?END:VEVENT/g),
    ([block]) => block!,
  );
}

/**
 * Perform a comprehensive RFC 5545 structural validation on an ICS string.
 * Returns an array of error messages (empty = valid).
 */
function validateIcs(ics: string): string[] {
  const errors: string[] = [];

  // ── 1. Line ending: every line MUST end with CRLF (RFC 5545 §3.1) ──────
  // Split on bare \n; if the file only uses \r\n every piece before \n will
  // end with \r.  A bare \n (without preceding \r) is a violation.
  const rawLines = ics.split("\n");
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i]!;
    // Last split element may be empty string after trailing \n – skip it
    if (i === rawLines.length - 1 && raw === "") continue;
    if (!raw.endsWith("\r")) {
      errors.push(
        `Line ${i + 1}: Missing CRLF line ending (found bare LF). Content: "${raw.slice(0, 60)}"`,
      );
    }
  }

  // ── 2. Unfolded logical lines for the rest of the checks ───────────────
  const lines = icsLines(ics);

  // ── 3. VCALENDAR wrapper (RFC 5545 §3.4) ───────────────────────────────
  if (lines[0] !== "BEGIN:VCALENDAR") {
    errors.push(
      `Line 1 must be "BEGIN:VCALENDAR", got "${lines[0] ?? "(empty)"}"`,
    );
  }
  if (lines[lines.length - 1] !== "END:VCALENDAR") {
    errors.push(
      `Last line must be "END:VCALENDAR", got "${lines[lines.length - 1] ?? "(empty)"}"`,
    );
  }

  // ── 4. Required VCALENDAR properties (RFC 5545 §3.6) ──────────────────
  const hasVersion = lines.some((l) => l.startsWith("VERSION:"));
  const hasProdId = lines.some((l) => l.startsWith("PRODID:"));
  if (!hasVersion) errors.push("Missing required VCALENDAR property: VERSION");
  if (!hasProdId) errors.push("Missing required VCALENDAR property: PRODID");

  // ── 5. Validate each VEVENT (RFC 5545 §3.6.1) ─────────────────────────
  const vevents = extractVEvents(ics);
  const seenUids = new Set<string>();

  for (let i = 0; i < vevents.length; i++) {
    const props = vevents[i]!;
    const label = `VEVENT #${i + 1}`;

    const propMap = new Map<string, string[]>();
    for (const p of props) {
      const colonIdx = p.indexOf(":");
      if (colonIdx === -1) {
        errors.push(`${label}: Malformed property line "${p.slice(0, 60)}"`);
        continue;
      }
      // Property name may contain parameters (e.g. DTSTART;VALUE=DATE:…)
      const key = p.slice(0, colonIdx).split(";")[0]!;
      if (!propMap.has(key)) propMap.set(key, []);
      propMap.get(key)!.push(p.slice(colonIdx + 1));
    }

    // Required: UID
    const uidValues = propMap.get("UID");
    if (!uidValues || uidValues.length === 0) {
      errors.push(`${label}: Missing REQUIRED property UID`);
    } else {
      if (uidValues.length > 1) {
        errors.push(`${label}: UID must not appear more than once`);
      }
      const uid = uidValues[0]!;
      if (seenUids.has(uid)) {
        errors.push(`${label}: Duplicate UID "${uid}"`);
      }
      seenUids.add(uid);
    }

    // Required: DTSTAMP
    const dtstampValues = propMap.get("DTSTAMP");
    if (!dtstampValues || dtstampValues.length === 0) {
      errors.push(`${label}: Missing REQUIRED property DTSTAMP`);
    } else {
      if (dtstampValues.length > 1) {
        errors.push(`${label}: DTSTAMP must not appear more than once`);
      }
      // Must be a valid UTC datetime
      if (!/^\d{8}T\d{6}Z$/.test(dtstampValues[0]!)) {
        errors.push(
          `${label}: DTSTAMP value "${dtstampValues[0]}" is not a valid UTC datetime (expected YYYYMMDDTHHmmssZ)`,
        );
      }
    }

    // Required: DTSTART
    const dtstartValues = propMap.get("DTSTART");
    if (!dtstartValues || dtstartValues.length === 0) {
      errors.push(`${label}: Missing REQUIRED property DTSTART`);
    } else {
      if (!/^\d{8}T\d{6}Z$/.test(dtstartValues[0]!)) {
        errors.push(
          `${label}: DTSTART value "${dtstartValues[0]}" is not a valid UTC datetime`,
        );
      }
    }

    const exdateValues = propMap.get("EXDATE") ?? [];
    for (const exdate of exdateValues) {
      if (!/^\d{8}T\d{6}Z$/.test(exdate)) {
        errors.push(
          `${label}: EXDATE value "${exdate}" is not a valid UTC datetime`,
        );
      } else if (
        dtstartValues?.[0] &&
        exdate.slice(9) !== dtstartValues[0].slice(9)
      ) {
        errors.push(
          `${label}: EXDATE value "${exdate}" does not use DTSTART time-of-day "${dtstartValues[0].slice(9)}"`,
        );
      }
    }

    // DTEND (not strictly required by RFC but expected for timetable events)
    const dtendValues = propMap.get("DTEND");
    if (dtendValues && dtendValues.length > 0) {
      if (!/^\d{8}T\d{6}Z$/.test(dtendValues[0]!)) {
        errors.push(
          `${label}: DTEND value "${dtendValues[0]}" is not a valid UTC datetime`,
        );
      }
    }

    // SUMMARY should be present
    if (!propMap.has("SUMMARY")) {
      errors.push(`${label}: Missing SUMMARY property (recommended)`);
    }

    // RRULE validation (basic)
    const rruleValues = propMap.get("RRULE");
    if (rruleValues && rruleValues.length > 0) {
      const rrule = rruleValues[0]!;
      if (!rrule.includes("FREQ=")) {
        errors.push(`${label}: RRULE missing FREQ component`);
      }
    }
  }

  // ── 6. Content line length (RFC 5545 §3.1): max 75 octets ─────────────
  // Check the raw (folded) lines, not the unfolded ones
  const foldedLines = ics.split("\r\n");
  for (let i = 0; i < foldedLines.length; i++) {
    const octets = new TextEncoder().encode(foldedLines[i]!).length;
    if (octets > 75) {
      errors.push(
        `Physical line ${i + 1} exceeds 75 octets (${octets}): "${foldedLines[i]!.slice(0, 40)}…"`,
      );
    }
  }

  // ── 7. Nesting: BEGIN/END must be balanced ─────────────────────────────
  let depth = 0;
  for (const line of lines) {
    if (line.startsWith("BEGIN:")) depth++;
    if (line.startsWith("END:")) depth--;
    if (depth < 0) {
      errors.push(
        "Unbalanced BEGIN/END: encountered END without matching BEGIN",
      );
      break;
    }
  }
  if (depth !== 0) {
    errors.push(`Unbalanced BEGIN/END: ${depth} unclosed component(s)`);
  }

  return errors;
}

// ─── Test data ───────────────────────────────────────────────────────────────

const SEMESTER_11320 = SEMESTER_INFO.find((s) => s.id === "11320")!;
const SEMESTER_11510 = SEMESTER_INFO.find((s) => s.id === "11510")!;

const SAMPLE_COURSE: CourseRow = {
  raw_id: "11320CS 135700",
  name_zh: "資料結構",
  name_en: "Data Structures",
  times: ["M3M4"],
  venues: ["台達館105"],
  teacher_zh: ["王大明"],
  teacher_en: ["Da-Ming Wang"],
};

const SNAPSHOT_COURSE_11510: CourseRow = {
  raw_id: "11510CS 101000",
  name_zh: "資料結構",
  name_en: "Data Structures",
  times: ["M3M4"],
  venues: ["台達館105"],
  teacher_zh: ["王大明"],
  teacher_en: ["Da-Ming Wang"],
};

const MULTI_DAY_COURSE: CourseRow = {
  raw_id: "11320EE 230100",
  name_zh: "電路學",
  name_en: "Circuit Theory",
  times: ["T1T2", "R1R2"],
  venues: ["工程一館201", "工程一館201"],
  teacher_zh: ["李小華"],
  teacher_en: ["Xiao-Hua Li"],
};

const EVENING_COURSE: CourseRow = {
  raw_id: "11320GE 110100",
  name_zh: "通識課程",
  name_en: "General Education",
  times: ["Wa"],
  venues: ["人社院A202"],
  teacher_zh: ["張三"],
  teacher_en: ["San Zhang"],
};

const SPECIAL_CHARS_COURSE: CourseRow = {
  raw_id: "11320MATH 290000",
  name_zh: "數學;專題,研究\\探索",
  name_en: "Math; Seminar, Research\\Exploration",
  times: ["F5F6"],
  venues: ["綜合三館R301; Room A"],
  teacher_zh: ["陳, 老師"],
  teacher_en: ["Prof. Chen, Jr."],
};

const NO_TIMES_COURSE: CourseRow = {
  raw_id: "11320CS 999900",
  name_zh: "獨立研究",
  name_en: "Independent Study",
  times: null,
  venues: null,
  teacher_zh: ["指導教授"],
  teacher_en: ["Advisor"],
};

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("validateIcs helper (sanity check)", () => {
  it("accepts the EMPTY_CALENDAR constant", () => {
    const errors = validateIcs(EMPTY_CALENDAR);
    expect(errors).toEqual([]);
  });

  it("rejects a completely empty string", () => {
    const errors = validateIcs("");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.includes("BEGIN:VCALENDAR"))).toBe(true);
  });

  it("rejects an ICS with bare LF line endings", () => {
    const bad = "BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n";
    const errors = validateIcs(bad);
    expect(errors.some((e) => e.includes("CRLF"))).toBe(true);
  });
});

describe("generateTimetableIcs – RFC 5545 compliance", () => {
  it("produces a valid ICS for a single course", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const errors = validateIcs(ics);
    expect(errors).toEqual([]);
  });

  it("produces a valid ICS for multiple courses", () => {
    const ics = generateTimetableIcs(
      [SAMPLE_COURSE, MULTI_DAY_COURSE, EVENING_COURSE],
      SEMESTER_11320,
    );
    const errors = validateIcs(ics);
    expect(errors).toEqual([]);
  });

  it("produces a valid ICS when courses contain special characters", () => {
    const ics = generateTimetableIcs([SPECIAL_CHARS_COURSE], SEMESTER_11320);
    const errors = validateIcs(ics);
    expect(errors).toEqual([]);
  });

  it("returns EMPTY_CALENDAR for courses with no scheduled times", () => {
    const ics = generateTimetableIcs([NO_TIMES_COURSE], SEMESTER_11320);
    expect(ics).toBe(EMPTY_CALENDAR);
    const errors = validateIcs(ics);
    expect(errors).toEqual([]);
  });

  it("returns EMPTY_CALENDAR for an empty courses array", () => {
    const ics = generateTimetableIcs([], SEMESTER_11320);
    expect(ics).toBe(EMPTY_CALENDAR);
  });

  it("starts with BEGIN:VCALENDAR", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  });

  it("ends with END:VCALENDAR followed by CRLF", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("uses CRLF line endings exclusively", () => {
    const ics = generateTimetableIcs(
      [SAMPLE_COURSE, MULTI_DAY_COURSE],
      SEMESTER_11320,
    );
    // After replacing all \r\n with nothing, there should be no remaining \n or \r
    const stripped = ics.replace(/\r\n/g, "");
    expect(stripped).not.toContain("\n");
    expect(stripped).not.toContain("\r");
  });
});

describe("generateTimetableIcs – VEVENT required properties", () => {
  it("every VEVENT has a UID", () => {
    const ics = generateTimetableIcs(
      [SAMPLE_COURSE, MULTI_DAY_COURSE],
      SEMESTER_11320,
    );
    const vevents = extractVEvents(ics);
    expect(vevents.length).toBeGreaterThan(0);
    for (const props of vevents) {
      expect(props.some((p) => p.startsWith("UID:"))).toBe(true);
    }
  });

  it("every VEVENT has a DTSTAMP", () => {
    const ics = generateTimetableIcs(
      [SAMPLE_COURSE, MULTI_DAY_COURSE],
      SEMESTER_11320,
    );
    const vevents = extractVEvents(ics);
    for (const props of vevents) {
      expect(props.some((p) => p.startsWith("DTSTAMP:"))).toBe(true);
    }
  });

  it("every VEVENT has a DTSTART", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    for (const props of vevents) {
      expect(props.some((p) => p.startsWith("DTSTART:"))).toBe(true);
    }
  });

  it("every VEVENT has a DTEND", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    for (const props of vevents) {
      expect(props.some((p) => p.startsWith("DTEND:"))).toBe(true);
    }
  });

  it("every VEVENT has a SUMMARY", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    for (const props of vevents) {
      expect(props.some((p) => p.startsWith("SUMMARY:"))).toBe(true);
    }
  });

  it("UIDs are unique across all VEVENTs", () => {
    const ics = generateTimetableIcs(
      [SAMPLE_COURSE, MULTI_DAY_COURSE, EVENING_COURSE],
      SEMESTER_11320,
    );
    const vevents = extractVEvents(ics);
    const uids = vevents.map(
      (props) => props.find((p) => p.startsWith("UID:"))!,
    );
    const uniqueUids = new Set(uids);
    expect(uniqueUids.size).toBe(uids.length);
  });

  it("DTSTAMP values are valid UTC datetime format", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    for (const props of vevents) {
      const dtstamp = props
        .find((p) => p.startsWith("DTSTAMP:"))!
        .replace("DTSTAMP:", "");
      expect(dtstamp).toMatch(/^\d{8}T\d{6}Z$/);
    }
  });
});

describe("generateTimetableIcs – event count", () => {
  it("produces 1 event for a single-day course", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    // M3M4 = one block on Monday
    expect(vevents).toHaveLength(1);
  });

  it("produces 2 events for a course with 2 separate time strings", () => {
    const ics = generateTimetableIcs([MULTI_DAY_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    // T1T2 and R1R2 = 2 events (Tuesday + Thursday)
    expect(vevents).toHaveLength(2);
  });

  it("produces correct total events for multiple courses", () => {
    const ics = generateTimetableIcs(
      [SAMPLE_COURSE, MULTI_DAY_COURSE, EVENING_COURSE],
      SEMESTER_11320,
    );
    const vevents = extractVEvents(ics);
    // 1 + 2 + 1 = 4
    expect(vevents).toHaveLength(4);
  });

  it("does not include academic selection periods in the timetable feed", () => {
    const ics = Reflect.apply(generateTimetableIcs, null, [
      [SAMPLE_COURSE],
      SEMESTER_11320,
      [{ id: "course-selection:add-drop" }],
    ]);

    expect(extractVEvents(ics)).toHaveLength(1);
    expect(ics).not.toContain("course-selection:add-drop");
  });
});

describe("generateTimetableIcs – RRULE recurrence", () => {
  it("includes weekly recurrence rule", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    for (const props of vevents) {
      const rrule = props.find((p) => p.startsWith("RRULE:"));
      expect(rrule).toBeDefined();
      expect(rrule).toContain("FREQ=WEEKLY");
      expect(rrule).toContain("INTERVAL=1");
      expect(rrule).toContain("UNTIL=");
      expect(rrule).not.toContain("COUNT=");
    }
  });

  it("keeps recurrence within the semester end", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const rrule = extractVEvents(ics)[0]!.find((p) => p.startsWith("RRULE:"));

    expect(rrule).toBe(
      "RRULE:FREQ=WEEKLY;BYDAY=MO;INTERVAL=1;UNTIL=20250607T160000Z",
    );
  });

  it("uses correct BYDAY abbreviation for Monday", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const rrule = vevents[0]!.find((p) => p.startsWith("RRULE:"))!;
    expect(rrule).toContain("BYDAY=MO");
  });

  it("uses correct BYDAY abbreviation for Tuesday and Thursday", () => {
    const ics = generateTimetableIcs([MULTI_DAY_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const rrules = vevents.map((p) => p.find((l) => l.startsWith("RRULE:"))!);
    const bydays = rrules.map((r) => r.match(/BYDAY=(\w+)/)?.[1]);
    expect(bydays).toContain("TU");
    expect(bydays).toContain("TH");
  });
});

describe("generateTimetableIcs – stable instants and UIDs", () => {
  it("encodes Taipei timetable times as the correct UTC instants", () => {
    const props = extractVEvents(
      generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320),
    )[0]!;

    expect(props).toContain("DTSTART:20250217T021000Z");
    expect(props).toContain("DTEND:20250217T040000Z");
  });

  it("keeps UIDs stable across fetches", () => {
    const getUids = (ics: string) =>
      extractVEvents(ics).map((props) =>
        props.find((p) => p.startsWith("UID:")),
      );

    expect(
      getUids(generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320)),
    ).toEqual(getUids(generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320)));
  });
});

describe("calendar response headers", () => {
  it("allows short-lived public caching for feed subscribers", () => {
    expect(CALENDAR_HEADERS["Cache-Control"]).toBe(
      "public, max-age=300, s-maxage=300",
    );
  });
});

describe("generateTimetableIcs – content correctness", () => {
  it("includes the course name in SUMMARY", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const summary = vevents[0]!.find((p) => p.startsWith("SUMMARY:"))!;
    expect(summary).toContain("資料結構");
  });

  it("includes the venue in LOCATION", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const location = vevents[0]!.find((p) => p.startsWith("LOCATION:"))!;
    expect(location).toContain("台達館105");
  });

  it("includes teacher names in DESCRIPTION", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const desc = vevents[0]!.find((p) => p.startsWith("DESCRIPTION:"))!;
    expect(desc).toContain("Da-Ming Wang");
  });

  it("includes course URL in DESCRIPTION", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const desc = vevents[0]!.find((p) => p.startsWith("DESCRIPTION:"))!;
    expect(desc).toContain("https://nthumods.com/courses/");
  });

  it("falls back to name_en when name_zh is null", () => {
    const course: CourseRow = {
      ...SAMPLE_COURSE,
      name_zh: null,
    };
    const ics = generateTimetableIcs([course], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const summary = vevents[0]!.find((p) => p.startsWith("SUMMARY:"))!;
    expect(summary).toContain("Data Structures");
  });

  it("falls back to 'Course' when both names are null", () => {
    const course: CourseRow = {
      ...SAMPLE_COURSE,
      name_zh: null,
      name_en: null,
    };
    const ics = generateTimetableIcs([course], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const summary = vevents[0]!.find((p) => p.startsWith("SUMMARY:"))!;
    expect(summary).toBe("SUMMARY:Course");
  });
});

describe("escapeIcsText", () => {
  it("escapes backslashes", () => {
    expect(escapeIcsText("a\\b")).toBe("a\\\\b");
  });

  it("escapes semicolons", () => {
    expect(escapeIcsText("a;b")).toBe("a\\;b");
  });

  it("escapes commas", () => {
    expect(escapeIcsText("a,b")).toBe("a\\,b");
  });

  it("escapes newlines", () => {
    expect(escapeIcsText("a\nb")).toBe("a\\nb");
  });

  it("handles multiple special characters together", () => {
    expect(escapeIcsText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
  });

  it("leaves plain text unchanged", () => {
    expect(escapeIcsText("Hello World 123")).toBe("Hello World 123");
  });
});

describe("generateTimetableIcs – special character escaping in output", () => {
  it("escapes special characters in SUMMARY", () => {
    const ics = generateTimetableIcs([SPECIAL_CHARS_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const summary = vevents[0]!.find((p) => p.startsWith("SUMMARY:"))!;
    // Raw semicolons and commas must be escaped
    expect(summary).not.toMatch(/(?<!\\);/);
    expect(summary).not.toMatch(/(?<!\\),/);
  });

  it("escapes special characters in LOCATION", () => {
    const ics = generateTimetableIcs([SPECIAL_CHARS_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const location = vevents[0]!.find((p) => p.startsWith("LOCATION:"))!;
    expect(location).not.toMatch(/(?<!\\);/);
  });

  it("escapes special characters in DESCRIPTION", () => {
    const ics = generateTimetableIcs([SPECIAL_CHARS_COURSE], SEMESTER_11320);
    const vevents = extractVEvents(ics);
    const desc = vevents[0]!.find((p) => p.startsWith("DESCRIPTION:"))!;
    // Commas in teacher names must be escaped
    expect(desc).not.toMatch(/(?<!\\),/);
  });

  it("passes full RFC validation with special characters", () => {
    const ics = generateTimetableIcs([SPECIAL_CHARS_COURSE], SEMESTER_11320);
    const errors = validateIcs(ics);
    expect(errors).toEqual([]);
  });
});

describe("foldLine", () => {
  it("does not modify short lines", () => {
    const short = "SUMMARY:Hello";
    expect(foldLine(short)).toBe(short);
  });

  it("does not modify a line at exactly 75 characters", () => {
    const exact = "X".repeat(75);
    expect(foldLine(exact)).toBe(exact);
  });

  it("folds a line longer than 75 characters", () => {
    const long = "DESCRIPTION:" + "A".repeat(100);
    const folded = foldLine(long);
    // Each physical line should be ≤75 octets
    const physicalLines = folded.split("\r\n");
    for (const pl of physicalLines) {
      expect(new TextEncoder().encode(pl).length).toBeLessThanOrEqual(75);
    }
  });

  it("continuation lines start with a space", () => {
    const long = "SUMMARY:" + "B".repeat(200);
    const folded = foldLine(long);
    const physicalLines = folded.split("\r\n");
    for (let i = 1; i < physicalLines.length; i++) {
      expect(physicalLines[i]![0]).toBe(" ");
    }
  });

  it("can be unfolded back to the original content", () => {
    const original =
      "DESCRIPTION:" + "Test content with many characters. ".repeat(10);
    const folded = foldLine(original);
    const unfolded = unfold(folded);
    expect(unfolded).toBe(original);
  });
});

describe("formatDateTime", () => {
  it("formats a UTC date correctly", () => {
    const d = new Date(Date.UTC(2025, 1, 17, 0, 0, 0));
    expect(formatDateTime(d)).toBe("20250217T000000Z");
  });

  it("zero-pads single digit months and days", () => {
    const d = new Date(Date.UTC(2025, 0, 5, 8, 5, 3));
    expect(formatDateTime(d)).toBe("20250105T080503Z");
  });

  it("handles end-of-year dates", () => {
    const d = new Date(Date.UTC(2024, 11, 31, 23, 59, 59));
    expect(formatDateTime(d)).toBe("20241231T235959Z");
  });
});

describe("taipeiTimeToUtc", () => {
  it("converts Taipei 08:00 to UTC 00:00", () => {
    expect(taipeiTimeToUtc("08:00")).toEqual({ hours: 0, minutes: 0 });
  });

  it("converts Taipei 13:20 to UTC 05:20", () => {
    expect(taipeiTimeToUtc("13:20")).toEqual({ hours: 5, minutes: 20 });
  });

  it("converts Taipei 00:00 to UTC 16:00 (previous day)", () => {
    expect(taipeiTimeToUtc("00:00")).toEqual({ hours: 16, minutes: 0 });
  });

  it("converts Taipei 21:30 to UTC 13:30", () => {
    expect(taipeiTimeToUtc("21:30")).toEqual({ hours: 13, minutes: 30 });
  });
});

describe("pad", () => {
  it("pads single digits", () => {
    expect(pad(0)).toBe("00");
    expect(pad(5)).toBe("05");
    expect(pad(9)).toBe("09");
  });

  it("does not pad double digits", () => {
    expect(pad(10)).toBe("10");
    expect(pad(31)).toBe("31");
    expect(pad(99)).toBe("99");
  });
});

describe("courseToEvents", () => {
  it("returns empty array for a course with no times", () => {
    expect(courseToEvents(NO_TIMES_COURSE)).toEqual([]);
  });

  it("parses a single time block", () => {
    const events = courseToEvents(SAMPLE_COURSE);
    expect(events).toHaveLength(1);
    expect(events[0]!.dayOfWeek).toBe(0); // M = Monday = index 0
    expect(events[0]!.venue).toBe("台達館105");
  });

  it("groups consecutive slots on the same day", () => {
    const events = courseToEvents(SAMPLE_COURSE);
    // M3M4 should be one event with startTime=2 (slot "3") endTime=3 (slot "4")
    expect(events[0]!.startTime).toBe(2); // "3" is index 2
    expect(events[0]!.endTime).toBe(3); // "4" is index 3
  });

  it("parses multiple time strings into separate events", () => {
    const events = courseToEvents(MULTI_DAY_COURSE);
    expect(events).toHaveLength(2);
    // T = Tuesday = index 1, R = Thursday = index 3
    const days = events.map((e) => e.dayOfWeek).sort();
    expect(days).toEqual([1, 3]);
  });

  it("handles evening slots", () => {
    const events = courseToEvents(EVENING_COURSE);
    expect(events).toHaveLength(1);
    expect(events[0]!.dayOfWeek).toBe(2); // W = Wednesday = index 2
    // "a" is the evening slot at index 10
    expect(events[0]!.startTime).toBe(10);
    expect(events[0]!.endTime).toBe(10);
  });

  it("handles empty time strings gracefully", () => {
    const course: CourseRow = {
      ...SAMPLE_COURSE,
      times: ["", "M1"],
      venues: ["", "Room A"],
    };
    const events = courseToEvents(course);
    expect(events).toHaveLength(1);
    expect(events[0]!.venue).toBe("Room A");
  });
});

describe("firstOccurrence", () => {
  it("finds Monday from a Sunday start", () => {
    // Taipei Feb 17, 2025 (Mon) → semStart = Feb 16 16:00 UTC (Sun UTC)
    const semStart = new Date(Date.UTC(2025, 1, 16, 16, 0, 0));
    const monday = firstOccurrence(semStart, 0); // 0 = Mon in MTWRFS
    expect(monday.getUTCDay()).toBe(1); // JS 1 = Monday
    expect(monday.getUTCDate()).toBe(17);
  });

  it("finds Saturday from a Sunday start", () => {
    const semStart = new Date(Date.UTC(2025, 1, 16, 16, 0, 0));
    const saturday = firstOccurrence(semStart, 5); // 5 = Sat in MTWRFS
    expect(saturday.getUTCDay()).toBe(6); // JS 6 = Saturday
    expect(saturday.getUTCDate()).toBe(22);
  });
});

describe("generateTimetableIcs – all semesters", () => {
  it("produces valid ICS for every defined semester", () => {
    for (const sem of SEMESTER_INFO) {
      const ics = generateTimetableIcs([SAMPLE_COURSE], sem);
      const errors = validateIcs(ics);
      expect(errors).toHaveLength(0);
    }
  });
});

describe("generateTimetableIcs – no-class dates", () => {
  const noClassDates = new Set(["2026-10-09", "2026-10-26", "2026-11-11"]);

  it.each([
    ["F3", "EXDATE:20261009T021000Z"],
    ["M3", "EXDATE:20261026T021000Z"],
    ["W3", "EXDATE:20261111T021000Z"],
  ] as const)("adds an EXDATE for %s classes", (time, exdate) => {
    const course = { ...SNAPSHOT_COURSE_11510, times: [time] };
    const ics = generateTimetableIcs(
      [course],
      SEMESTER_11510,
      noClassDates,
      new Date(Date.UTC(2026, 9, 9, 12, 0, 0)),
    );

    expect(ics).toContain(exdate);
    expect(validateIcs(ics)).toEqual([]);
  });

  it("does not exclude a Tuesday class when no Tuesday is a no-class date", () => {
    const course = { ...SNAPSHOT_COURSE_11510, times: ["T3"] };
    const ics = generateTimetableIcs(
      [course],
      SEMESTER_11510,
      noClassDates,
      new Date(Date.UTC(2026, 9, 9, 12, 0, 0)),
    );

    expect(ics).not.toContain("EXDATE:");
  });

  it("uses each VEVENT DTSTART time-of-day for every EXDATE", () => {
    const course = { ...SNAPSHOT_COURSE_11510, times: ["M1M2", "W3"] };
    const ics = generateTimetableIcs(
      [course],
      SEMESTER_11510,
      new Set(["2026-10-26", "2026-11-11"]),
      new Date(Date.UTC(2026, 9, 9, 12, 0, 0)),
    );
    const vevents = extractVEvents(ics);

    expect(vevents).toHaveLength(2);
    for (const props of vevents) {
      const dtstart = props.find((line) => line.startsWith("DTSTART:"))!;
      const exdates = props.filter((line) => line.startsWith("EXDATE:"));
      expect(exdates).toHaveLength(1);
      expect(exdates[0]!.slice(16)).toBe(dtstart.slice(17));
      expect(exdates[0]).toMatch(/^EXDATE:\d{8}T\d{6}Z$/);
    }
    expect(validateIcs(ics)).toEqual([]);
  });
});

describe("semester data", () => {
  it("keeps the Worker mirror equal to the canonical shared table", () => {
    const normalize = (semesters: typeof SEMESTER_INFO) =>
      semesters.map(({ id, year, semester, begins, ends, hasCourses }) => ({
        id,
        year,
        semester,
        begins: begins.getTime(),
        ends: ends.getTime(),
        hasCourses,
      }));

    expect(normalize(SEMESTER_INFO)).toEqual(normalize(canonicalSemesterInfo));
  });
});

describe("timetable ICS route", () => {
  it.each([
    [
      "valid course selection",
      "/calendar.ics?semester=11510&semester_11510=course-1",
      200,
    ],
    [
      "explicitly empty course selection",
      "/calendar.ics?semester=11510&semester_11510=",
      400,
    ],
    ["missing course selection", "/calendar.ics?semester=11510", 400],
    ["missing semester", "/calendar.ics?semester_11510=course-1", 400],
    [
      "malformed oversized course id",
      `/calendar.ics?semester=11510&semester_11510=${"x".repeat(101)}`,
      400,
    ],
    [
      "unknown semester",
      "/calendar.ics?semester=11610&semester_11610=course-1",
      400,
    ],
  ] as const)(
    "keeps origin/main status for %s",
    async (_name, url, expectedStatus) => {
      const response = await timetableIcsApp.request(url);

      expect(response.status).toBe(expectedStatus);
    },
  );

  it("splits contiguous periods and preserves plain TA ids", () => {
    const selection = parseTaSelection("a,b:M7.M8", ["a", "b"]);
    expect(selection?.get("a")?.size).toBe(0);
    const body = generateTimetableIcs(
      [
        {
          ...SAMPLE_COURSE,
          raw_id: "b",
          name_zh: "Mixed",
          times: ["M6M7M8R6"],
        },
      ],
      SEMESTER_INFO[0]!,
      [],
      new Date(),
      selection!,
    );
    expect(body.match(/^SUMMARY:.*$/gm)).toEqual([
      "SUMMARY:Mixed",
      "SUMMARY:(TA) Mixed",
      "SUMMARY:Mixed",
    ]);
    expect(body).toMatch(/DTSTART:\d+T073000Z\r\nDTEND:\d+T092000Z/);
  });

  it.each([
    "a:",
    "a:X1",
    "a:M0",
    "a:M1.",
    "a:M1.M1",
    "a:M1:R2",
    "a:M1,b:wrong",
    "a,a",
    "other",
    "a|b",
    "a:M1&ta_11510=b",
  ])("rejects invalid TA query %s", async (value) => {
    expect(
      (
        await timetableIcsApp.request(
          "/calendar.ics?semester=11510&semester_11510=a,b&ta_11510=" + value,
        )
      ).status,
    ).toBe(400);
  });

  it("decodes URL-encoded course and period selections in the feed", async () => {
    const query = new URLSearchParams({
      semester: "11510",
      semester_11510: "A  1,mixed",
      ta_11510: "A  1,mixed:M7.M8",
    });
    const response = await timetableIcsApp.request("/calendar.ics?" + query);
    expect((await response.text()).match(/^SUMMARY:.*$/gm)).toEqual([
      "SUMMARY:(TA) A  1",
      "SUMMARY:(TA) mixed",
      "SUMMARY:mixed",
    ]);
  });

  it("marks only selected TA classes and rejects oversized TA ids", async () => {
    const url = "/calendar.ics?semester=11510&semester_11510=a,b&ta_11510=";
    const body = await (await timetableIcsApp.request(url + "b")).text();
    expect(body).toContain("SUMMARY:a\r\n");
    expect(body).toContain("SUMMARY:(TA) b\r\n");
    expect((await timetableIcsApp.request(url + "x".repeat(101))).status).toBe(
      400,
    );
  });

  it("supports HEAD and conditional requests without changing the feed URL", async () => {
    setSystemTime(new Date("2026-10-09T12:00:00Z"));
    try {
      const url = "/calendar.ics?semester=11510&semester_11510=course-1";
      const first = await timetableIcsApp.request(url);
      const etag = first.headers.get("ETag");

      expect(first.status).toBe(200);
      expect(etag).toMatch(/^W\/"[0-9a-f]{64}"$/);
      expect(first.headers.get("Cache-Control")).toBe(
        CALENDAR_HEADERS["Cache-Control"],
      );
      expect(first.headers.get("Vary")).toBe("Accept-Encoding");
      expect(first.headers.get("Content-Disposition")).toBe(
        "attachment; filename=timetable.ics",
      );
      expect((await first.text()).includes("BEGIN:VEVENT")).toBe(true);

      const head = await timetableIcsApp.request(url, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("Content-Type")).toBe(
        "text/calendar; charset=utf-8",
      );
      expect(await head.text()).toBe("");
    } finally {
      setSystemTime();
    }
  });

  it("retries a failed academic fetch after five minutes and serves recovered EXDATEs", async () => {
    const originalFetch = globalThis.fetch;
    const originalCalendarApiKey = process.env.CALENDAR_API_KEY;
    const url = "/calendar.ics?semester=11420&semester_11420=course-1";
    let fetchCalls = 0;

    try {
      process.env.CALENDAR_API_KEY = "test-key";
      setSystemTime(new Date("2026-03-01T12:00:00Z"));
      globalThis.fetch = mock(async () => {
        fetchCalls += 1;
        if (fetchCalls === 1) throw new Error("academic calendar unavailable");
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "holiday",
                summary: "Holiday (no class)",
                start: { date: "2026-03-02" },
                end: { date: "2026-03-03" },
              },
            ],
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }) as unknown as typeof fetch;

      const failed = await timetableIcsApp.request(url);
      expect(await failed.text()).not.toContain("EXDATE:");
      expect(fetchCalls).toBe(1);

      setSystemTime(new Date("2026-03-01T12:04:59Z"));
      const beforeRetry = await timetableIcsApp.request(url);
      expect(await beforeRetry.text()).not.toContain("EXDATE:");
      expect(fetchCalls).toBe(1);

      setSystemTime(new Date("2026-03-01T12:05:00Z"));
      const recovered = await timetableIcsApp.request(url);
      expect(await recovered.text()).toContain("EXDATE:20260302T000000Z");
      expect(fetchCalls).toBe(2);
    } finally {
      globalThis.fetch = originalFetch;
      if (originalCalendarApiKey === undefined) {
        delete process.env.CALENDAR_API_KEY;
      } else {
        process.env.CALENDAR_API_KEY = originalCalendarApiKey;
      }
      setSystemTime();
    }
  });

  it("serves the same feed when the academic calendar fetch fails", async () => {
    setSystemTime(new Date("2026-10-09T12:00:00Z"));
    const originalFetch = globalThis.fetch;
    const originalCalendarApiKey = process.env.CALENDAR_API_KEY;
    const url = "/calendar.ics?semester=11510&semester_11510=course-1";

    try {
      delete process.env.CALENDAR_API_KEY;
      const today = await timetableIcsApp.request(url);
      const todayBody = await today.text();

      process.env.CALENDAR_API_KEY = "test-key";
      globalThis.fetch = mock(async () => {
        throw new Error("academic calendar unavailable");
      }) as unknown as typeof fetch;
      const fallback = await timetableIcsApp.request(url);

      expect(fallback.status).toBe(200);
      expect(await fallback.text()).toBe(todayBody);
    } finally {
      globalThis.fetch = originalFetch;
      if (originalCalendarApiKey === undefined) {
        delete process.env.CALENDAR_API_KEY;
      } else {
        process.env.CALENDAR_API_KEY = originalCalendarApiKey;
      }
      setSystemTime();
    }
  });

  it("keeps unchanged timetable ETags stable across different DTSTAMP values", async () => {
    setSystemTime(new Date("2026-10-09T12:00:00Z"));
    try {
      const url = "/calendar.ics?semester=11510&semester_11510=course-1";
      const first = await timetableIcsApp.request(url);
      const firstBody = await first.text();
      const firstEtag = first.headers.get("ETag");

      setSystemTime(new Date("2026-10-09T12:10:00Z"));
      const second = await timetableIcsApp.request(url);
      const secondBody = await second.text();
      const secondEtag = second.headers.get("ETag");

      expect(firstBody).not.toBe(secondBody);
      expect(firstBody.match(/DTSTAMP:[^\r\n]+/)?.[0]).not.toBe(
        secondBody.match(/DTSTAMP:[^\r\n]+/)?.[0],
      );
      expect(firstEtag).toBe(secondEtag);

      const changed = await timetableIcsApp.request(
        "/calendar.ics?semester=11510&semester_11510=course-2",
      );
      expect(changed.headers.get("ETag")).not.toBe(firstEtag);
    } finally {
      setSystemTime();
    }
  });

  it.each(["strong", "weak", "list", "wildcard"] as const)(
    "returns 304 for %s If-None-Match validators",
    async (kind) => {
      setSystemTime(new Date("2026-10-09T12:00:00Z"));
      try {
        const url = "/calendar.ics?semester=11510&semester_11510=course-1";
        const first = await timetableIcsApp.request(url);
        const etag = first.headers.get("ETag")!;
        const ifNoneMatch = {
          strong: etag.slice(2),
          weak: etag,
          list: `"unrelated", ${etag}`,
          wildcard: "*",
        }[kind];

        const response = await timetableIcsApp.request(url, {
          headers: { "If-None-Match": ifNoneMatch },
        });

        expect(response.status).toBe(304);
        expect(response.headers.get("ETag")).toBe(etag);
        expect(await response.text()).toBe("");
      } finally {
        setSystemTime();
      }
    },
  );

  it("rejects an unsupported semester with a clear error and log", async () => {
    const errorSpy = spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await timetableIcsApp.request(
        "/calendar.ics?semester=11610&semester_11610=11610-CS-101",
      );

      expect(response.status).toBe(400);
      expect(await response.text()).toBe(
        'Bad Request: unsupported semester "11610"; no calendar generated',
      );
      expect(errorSpy).toHaveBeenCalledWith(
        '[timetable-ics] Bad Request: unsupported semester "11610"; no calendar generated',
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it.each([101, 250])(
    "accepts %i course IDs and queries them in 100-ID chunks",
    async (count) => {
      queriedCourseIds.length = 0;
      const courseIds = Array.from(
        { length: count },
        (_, index) => `course-${index}`,
      );
      const response = await timetableIcsApp.request(
        `/calendar.ics?semester=11510&semester_11510=${courseIds.join(",")}`,
      );

      expect(response.status).toBe(200);
      expect(queriedCourseIds.map((ids) => ids.length)).toEqual(
        count === 101 ? [100, 1] : [100, 100, 50],
      );
      expect(extractVEvents(await response.text())).toHaveLength(count);
    },
  );
});

describe("generateTimetableIcs – 11510 compatibility", () => {
  it("keeps the fixed 11510 feed byte-identical", () => {
    const ics = generateTimetableIcs(
      [SNAPSHOT_COURSE_11510],
      SEMESTER_11510,
      undefined,
      new Date(Date.UTC(2026, 9, 9, 12, 0, 0)),
    );

    expect(ics).toBe(
      [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//NTHUMods//Timetable//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:NTHUMods",
        "REFRESH-INTERVAL;VALUE=DURATION:PT5M",
        "X-PUBLISHED-TTL:PT5M",
        "BEGIN:VEVENT",
        "UID:11510CS 101000-0-2@nthumods.com",
        "DTSTAMP:20261009T120000Z",
        "DTSTART:20260907T021000Z",
        "DTEND:20260907T040000Z",
        "RRULE:FREQ=WEEKLY;BYDAY=MO;INTERVAL=1;UNTIL=20261226T160000Z",
        "SUMMARY:資料結構",
        "DESCRIPTION:Data Structures\\n王大明\\nDa-Ming Wang\\nhttps://nthumods.com/",
        " courses/11510CS%20101000",
        "LOCATION:台達館105",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n") + "\r\n",
    );
  });

  it("keeps every realistic VEVENT block byte-identical to origin/main", () => {
    const ics = generateTimetableIcs(
      [SNAPSHOT_COURSE_11510, MULTI_DAY_COURSE],
      SEMESTER_11510,
      undefined,
      new Date(Date.UTC(2026, 9, 9, 12, 0, 0)),
    );
    expect(extractVEventBlocks(ics)).toEqual([
      [
        "BEGIN:VEVENT",
        "UID:11510CS 101000-0-2@nthumods.com",
        "DTSTAMP:20261009T120000Z",
        "DTSTART:20260907T021000Z",
        "DTEND:20260907T040000Z",
        "RRULE:FREQ=WEEKLY;BYDAY=MO;INTERVAL=1;UNTIL=20261226T160000Z",
        "SUMMARY:資料結構",
        "DESCRIPTION:Data Structures\\n王大明\\nDa-Ming Wang\\nhttps://nthumods.com/",
        " courses/11510CS%20101000",
        "LOCATION:台達館105",
        "END:VEVENT",
      ].join("\r\n"),
      [
        "BEGIN:VEVENT",
        "UID:11320EE 230100-1-0@nthumods.com",
        "DTSTAMP:20261009T120000Z",
        "DTSTART:20260908T000000Z",
        "DTEND:20260908T015000Z",
        "RRULE:FREQ=WEEKLY;BYDAY=TU;INTERVAL=1;UNTIL=20261226T160000Z",
        "SUMMARY:電路學",
        "DESCRIPTION:Circuit Theory\\n李小華\\nXiao-Hua Li\\nhttps://nthumods.com/co",
        " urses/11320EE%20230100",
        "LOCATION:工程一館201",
        "END:VEVENT",
      ].join("\r\n"),
      [
        "BEGIN:VEVENT",
        "UID:11320EE 230100-3-0@nthumods.com",
        "DTSTAMP:20261009T120000Z",
        "DTSTART:20260910T000000Z",
        "DTEND:20260910T015000Z",
        "RRULE:FREQ=WEEKLY;BYDAY=TH;INTERVAL=1;UNTIL=20261226T160000Z",
        "SUMMARY:電路學",
        "DESCRIPTION:Circuit Theory\\n李小華\\nXiao-Hua Li\\nhttps://nthumods.com/co",
        " urses/11320EE%20230100",
        "LOCATION:工程一館201",
        "END:VEVENT",
      ].join("\r\n"),
    ]);
  });
});

describe("generateTimetableIcs – edge cases", () => {
  it("handles a course with only null fields gracefully", () => {
    const minimal: CourseRow = {
      raw_id: "11320XX 000000",
      name_zh: null,
      name_en: null,
      times: ["M1"],
      venues: null,
      teacher_zh: null,
      teacher_en: null,
    };
    const ics = generateTimetableIcs([minimal], SEMESTER_11320);
    const errors = validateIcs(ics);
    expect(errors).toEqual([]);
    const vevents = extractVEvents(ics);
    expect(vevents.length).toBe(1);
    const summary = vevents[0]!.find((p) => p.startsWith("SUMMARY:"))!;
    expect(summary).toBe("SUMMARY:Course");
  });

  it("handles many courses without UID collision", () => {
    const courses: CourseRow[] = [];
    for (let i = 0; i < 20; i++) {
      courses.push({
        raw_id: `11320CS ${String(i).padStart(6, "0")}`,
        name_zh: `課程${i}`,
        name_en: `Course ${i}`,
        times: ["M1M2"],
        venues: [`Room ${i}`],
        teacher_zh: [`教師${i}`],
        teacher_en: [`Teacher ${i}`],
      });
    }
    const ics = generateTimetableIcs(courses, SEMESTER_11320);
    const errors = validateIcs(ics);
    expect(errors).toEqual([]);
    const vevents = extractVEvents(ics);
    expect(vevents).toHaveLength(20);
  });

  it("handles a course spanning many consecutive slots", () => {
    const longCourse: CourseRow = {
      raw_id: "11320CS 888800",
      name_zh: "長時段課程",
      name_en: "Long Course",
      // 6 consecutive morning slots: 1,2,3,4,n,5
      times: ["M1M2M3M4MnM5"],
      venues: ["教室"],
      teacher_zh: ["教師"],
      teacher_en: ["Teacher"],
    };
    const ics = generateTimetableIcs([longCourse], SEMESTER_11320);
    const errors = validateIcs(ics);
    expect(errors).toEqual([]);
    const vevents = extractVEvents(ics);
    // Should be one continuous block
    expect(vevents).toHaveLength(1);
  });

  it("VCALENDAR contains VERSION and PRODID", () => {
    const ics = generateTimetableIcs([SAMPLE_COURSE], SEMESTER_11320);
    const lines = icsLines(ics);
    expect(lines).toContain("VERSION:2.0");
    expect(lines.some((l) => l.startsWith("PRODID:"))).toBe(true);
  });
});
