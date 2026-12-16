import { expect, test } from "bun:test";
import {
  ccxpListingHasCourses,
  fetchOcrResult,
  isWrongCheckCode,
  isSyllabusPdfAvailable,
  parseSyllabusMarkup,
  scrapeArchivedCourses,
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

const wrongCheckCodeHtml =
  "<script>alert('驗證碼錯誤! Wrong check code!');window.location.href='JH629001.php';</script>";
const emptyListing = "<table><tr><td>科號</td></tr><tr><td></td></tr>";
const courseListing = `${emptyListing}<tr>${[
  course.raw_id,
  "Computer Science",
  "3",
  "",
  "",
  "",
  "50",
  "",
  "10",
  "",
  "",
]
  .map((cell) => `<td>${cell}</td>`)
  .join("")}</tr><tr><td></td></tr></table>`;

const withMockedCourseScrape = async (
  listings: string[],
  check: (
    scrape: (skipIfEmpty?: boolean) => Promise<Course[]>,
    requests: string[],
  ) => Promise<void>,
  departmentOption = '<option value="CS">CS Computer Science</option>',
) => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  let sessions = 0;
  let posts = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/JH629001.php")) {
      const store = `session${++sessions}`;
      requests.push(store);
      return new Response(
        `<img src="auth_img.php?ACIXSTORE=${store}"><select name="cou_code">${departmentOption}</select>`,
      );
    }
    if (url.hostname === "ocr.nthumods.com") {
      requests.push("ocr");
      expect(url.searchParams.get("url")).toContain(
        `ACIXSTORE=session${sessions}`,
      );
      return new Response(String(100 + sessions));
    }
    if (url.pathname.endsWith("/JH629002.php")) {
      requests.push("post");
      expect(init?.method).toBe("POST");
      const body = init?.body as URLSearchParams;
      expect(body.get("ACIXSTORE")).toBe(`session${sessions}`);
      expect(body.get("auth_num")).toBe(String(100 + sessions));
      expect(body.get("cou_code")).toBe("CS");
      // Encode the Chinese text in Big5, as CCXP does.
      return new Response(
        Buffer.from(
          listings[posts++]
            .replace("科號", "\xac\xec\xb8\xb9")
            .replace("驗證碼錯誤", "\xc5\xe7\xc3\xd2\xbd\x58\xbf\xf9\xbb\x7e"),
          "latin1",
        ),
      );
    }
    requests.push(init?.method ?? "GET");
    return new Response(init?.method === "POST" ? null : "[]");
  }) as unknown as typeof fetch;

  try {
    await check(
      (skipIfEmpty) =>
        scrapeArchivedCourses(
          {
            SUPABASE_URL: "https://supabase.example",
            SUPABASE_SERVICE_ROLE_KEY: "test-key",
          },
          course.semester,
          { skipIfEmpty, sessionRetryDelayMs: 0 },
        ),
      requests,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
};

test("detects either language in a CCXP check code rejection", () => {
  expect(isWrongCheckCode("驗證碼錯誤")).toBe(true);
  expect(isWrongCheckCode("Wrong check code")).toBe(true);
  expect(isWrongCheckCode(courseListing)).toBe(false);
});

test("opens a fresh session after a rejection and reuses the accepted listing", async () => {
  await withMockedCourseScrape(
    [wrongCheckCodeHtml, courseListing],
    async (scrape, requests) => {
      const courses = await scrape(true);
      expect(courses.map(({ raw_id }) => raw_id)).toEqual([course.raw_id]);
      expect(requests).toEqual([
        "session1",
        "ocr",
        "post",
        "session2",
        "ocr",
        "post",
        "GET",
        "POST",
      ]);
    },
  );
});

test("fails after five rejected sessions without contacting Supabase", async () => {
  await withMockedCourseScrape(
    Array.from({ length: 5 }, () => wrongCheckCodeHtml),
    async (scrape, requests) => {
      await expect(scrape()).rejects.toThrow(
        "rejected the check code after 5 sessions",
      );
      expect(requests).toEqual(
        Array.from({ length: 5 }, (_, index) => [
          `session${index + 1}`,
          "ocr",
          "post",
        ]).flat(),
      );
    },
  );
});

test("fails when a required semester has no courses", async () => {
  await withMockedCourseScrape(
    [`${emptyListing}</table>`],
    async (scrape, requests) => {
      await expect(scrape()).rejects.toThrow("No CCXP courses found");
      expect(requests).toEqual(["session1", "ocr", "post"]);
    },
  );
});

test("skips an optional semester when CCXP returns a valid empty table", async () => {
  await withMockedCourseScrape(
    [`${emptyListing}</table>`],
    async (scrape, requests) => {
      await expect(scrape(true)).resolves.toEqual([]);
      expect(requests).toEqual(["session1", "ocr", "post"]);
    },
  );
});

test("fails when the landing page has no departments", async () => {
  await withMockedCourseScrape(
    [],
    async (scrape, requests) => {
      await expect(scrape(true)).rejects.toThrow("No CCXP departments found");
      expect(requests).toEqual(["session1", "ocr"]);
    },
    "",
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

const syllabusSection = (heading: string, cell: string) =>
  `<table><tr class="class1"><td>${heading}</td></tr><tr><td class="class2">${cell}</td></tr></table>`;

test("reads the CCXP syllabus sections by heading, not table position", async () => {
  // Saved from CCXP on 2026-12-16: the brief is table 2 and the syllabus
  // table 3, where the old parser read tables 4 and 5 and got nothing.
  const markup = await Bun.file(
    new URL(
      "../../../services/api/src/fixtures/ccxp/syllabus_11520CS135500.html",
      import.meta.url,
    ),
  ).text();
  const syllabus = parseSyllabusMarkup(markup);

  expect(syllabus?.brief?.trim()).toStartWith(
    "This course introduces the fundamental principles of programming",
  );
  expect(syllabus?.keywords).toBe(
    "Course keywords: Python programming, problem solving, basic data structures, preliminary algorithms",
  );
  expect(syllabus?.content).toContain("Elements of Programming");
  expect(syllabus?.pdfHref).toBeNull();
});

test("returns null for changed or error markup instead of empty fields", () => {
  const markup = Array.from({ length: 6 }, () => "<table></table>").join("");
  expect(parseSyllabusMarkup(markup)).toBeNull();
  expect(parseSyllabusMarkup("<html>error</html>")).toBeNull();
});

test("marks a syllabus PDF available only after its upload succeeds", () => {
  expect(isSyllabusPdfAvailable("/file.pdf", false)).toBe(false);
  expect(isSyllabusPdfAvailable("/file.pdf", true)).toBe(true);
  expect(isSyllabusPdfAvailable(null, true)).toBe(false);
});

test("extracts an upstream PDF link from the syllabus content cell", () => {
  const marker = "觀看上傳之檔案(.pdf)";
  const markup = [
    syllabusSection("課程簡述 (Brief course description)", "Brief"),
    syllabusSection(
      "課程大綱 (Syllabus)",
      `${marker}<a href="/syllabus.pdf">PDF</a>`,
    ),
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
