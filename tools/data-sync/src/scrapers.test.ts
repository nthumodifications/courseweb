import { expect, test } from "bun:test";
import {
  ccxpListingHasCourses,
  fetchOcrResult,
  isSyllabusPdfAvailable,
  parseSyllabusMarkup,
  shouldSkipUpcomingSemesterScrape,
  syncCourseRows,
} from "./scrapers";
import { cleanScrapedHtmlText, cleanScrapedText } from "./utils";
import type { Course } from "./types";

const course: Course = {
  capacity: 50,
  course: "CS 1010",
  department: "CS",
  semester: "11510",
  class: "0",
  name_en: "Computer Science",
  name_zh: "計算機科學",
  teacher_en: ["Wang"],
  teacher_zh: ["王老師"],
  credits: 3,
  reserve: 0,
  ge_type: "",
  ge_target: "",
  language: "中",
  compulsory_for: [],
  elective_for: [],
  venues: ["人社院"],
  times: ["1A"],
  first_specialization: [],
  second_specialization: [],
  cross_discipline: [],
  tags: [],
  no_extra_selection: false,
  note: "",
  closed_mark: "",
  prerequisites: "",
  restrictions: "",
  raw_id: "11510-CS 101000",
  enrolled: 10,
  updated_at: "2026-10-21T00:00:00.000Z",
};

test("sends a browser-like User-Agent to the OCR service", async () => {
  const originalFetch = globalThis.fetch;
  let requestInit: RequestInit | undefined;
  globalThis.fetch = (async (
    _input: RequestInfo | URL,
    init: RequestInit | undefined,
  ) => {
    requestInit = init;
    return new Response("123", { status: 200 });
  }) as unknown as typeof fetch;

  try {
    await expect(fetchOcrResult("test-store")).resolves.toBe("123");
  } finally {
    globalThis.fetch = originalFetch;
  }

  expect(new Headers(requestInit?.headers).get("User-Agent")).toStartWith(
    "Mozilla/5.0",
  );
});

test("continues to course upsert when course change logging times out", async () => {
  const upsertedChunks: Course[][] = [];
  const neverResolves = new Promise<never>(() => {});
  const supabase = {
    from(table: string) {
      if (table === "courses") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                range: async () => ({ data: [course], error: null }),
              }),
            }),
          }),
          upsert: async (rows: Course[]) => {
            upsertedChunks.push(rows);
            return { error: null };
          },
        };
      }

      return {
        select: () => ({
          eq: () => ({
            in: () => ({
              order: () => ({
                range: () => neverResolves,
              }),
            }),
          }),
        }),
      };
    },
  } as unknown as Parameters<typeof syncCourseRows>[0];

  await syncCourseRows(supabase, "11510", [course], {
    changeLogTimeoutMs: 10,
  });

  expect(upsertedChunks).toEqual([[course]]);
});

test("uses one detected_at timestamp across course change insert chunks", async () => {
  const previousCourses = Array.from({ length: 501 }, (_, index) => ({
    ...course,
    raw_id: `11510-CS ${String(index).padStart(4, "0")}00`,
    capacity: 50,
  }));
  const currentCourses = previousCourses.map((previous) => ({
    ...previous,
    capacity: 60,
  }));
  const insertedChanges: Array<{ detected_at: string }> = [];
  const supabase = {
    from(table: string) {
      if (table === "courses") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                range: async () => ({ data: previousCourses, error: null }),
              }),
            }),
          }),
          upsert: async () => ({ error: null }),
        };
      }

      return {
        select: () => ({
          eq: () => ({
            in: () => ({
              order: () => ({
                range: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        }),
        insert: async (rows: Array<{ detected_at: string }>) => {
          insertedChanges.push(...rows);
          return { error: null };
        },
      };
    },
  } as unknown as Parameters<typeof syncCourseRows>[0];

  await syncCourseRows(supabase, "11510", currentCourses);

  expect(insertedChanges).toHaveLength(501);
  expect(
    new Set(insertedChanges.map(({ detected_at }) => detected_at)).size,
  ).toBe(1);
  expect(new Date(insertedChanges[0].detected_at).toString()).not.toBe(
    "Invalid Date",
  );
});

test("upcoming semester probe detects a course in the department listing", () => {
  expect(
    ccxpListingHasCourses(
      "<table><tr><td>科號</td></tr><tr><td>欄位</td></tr><tr><td>11520CS 101</td></tr></table>",
    ),
  ).toBe(true);
});

test("upcoming semester probe skips a listing with no courses", () => {
  expect(
    ccxpListingHasCourses(
      "<table><tr><td>科號</td></tr><tr><td>欄位</td></tr><tr><td></td></tr></table>",
    ),
  ).toBe(false);
});

test("upcoming semester probe treats an unknown listing as inconclusive", () => {
  expect(ccxpListingHasCourses("<html><body>error</body></html>")).toBe(
    undefined,
  );
});

test("does not treat a missing CCXP syllabus content cell as a PDF", () => {
  const markup = Array.from({ length: 5 }, () => "<table></table>").join("");
  const syllabus = parseSyllabusMarkup(markup);

  expect(syllabus).toEqual({
    brief: null,
    keywords: null,
    content: null,
    pdfHref: null,
  });
  expect(isSyllabusPdfAvailable(syllabus.pdfHref, false)).toBe(false);
});

test("marks a syllabus PDF available only after its upload succeeds", () => {
  expect(isSyllabusPdfAvailable("/file.pdf", false)).toBe(false);
  expect(isSyllabusPdfAvailable("/file.pdf", true)).toBe(true);
  expect(isSyllabusPdfAvailable(null, true)).toBe(false);
});

test("extracts an upstream PDF link from the syllabus content cell", () => {
  const marker = "觀看上傳之檔案(.pdf)";
  const markup = [
    ...Array.from({ length: 5 }, () => "<table></table>"),
    `<table><td class="class2">${marker}<a href="/syllabus.pdf">PDF</a></td></table>`,
  ].join("");

  expect(parseSyllabusMarkup(markup)).toMatchObject({
    content: null,
    pdfHref: "/syllabus.pdf",
  });
});

test("skips only when a valid listing confirms that the term is empty", () => {
  expect(
    shouldSkipUpcomingSemesterScrape(
      "<table><tr><td>科號</td></tr><tr><td>欄位</td></tr><tr><td></td></tr></table>",
    ),
  ).toBe(true);
  expect(
    shouldSkipUpcomingSemesterScrape(
      "<table><tr><td>科號</td></tr><tr><td>欄位</td></tr><tr><td>11520CS 101</td></tr></table>",
    ),
  ).toBe(false);
  expect(
    shouldSkipUpcomingSemesterScrape("<html><body>error</body></html>"),
  ).toBe(false);
});

test("cleans &#160;, &nbsp;, HTML tags, and entities from scraped course text", () => {
  expect(
    cleanScrapedHtmlText(
      '<font color="black">Introduction&#160;to&#160;Sociology &amp; Law</font>',
    ),
  ).toBe("Introduction to Sociology & Law");
  expect(cleanScrapedHtmlText("Wang,&nbsp;Po-Chiun&#xA0;")).toBe(
    "Wang, Po-Chiun",
  );
  expect(cleanScrapedText("人社院\u00a0C310")).toBe("人社院 C310");
});
