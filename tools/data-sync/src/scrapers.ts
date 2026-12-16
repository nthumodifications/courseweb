/**
 * @fileoverview
 * Course data scraping functions adapted from API service
 * These functions scrape course data and syllabus information, then sync them to Supabase
 */

import {
  HTMLOptionElement,
  HTMLTableCellElement,
  HTMLTableElement,
  parseHTML,
} from "linkedom/worker";
import type { Course, Department, SyncEnvironment } from "./types";
import {
  diffCourseRows,
  isCompleteCourseSnapshot,
  TRACKED_COURSE_FIELDS,
  type CourseSnapshot,
} from "./course-diff";
import {
  retryWithBackoff,
  parseArchivedCourseRow,
  createSupabaseClient,
  SCRAPER_USER_AGENT,
  sleep,
} from "./utils";

const baseUrl = `https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/JH/6/6.2/6.2.9/JH629002.php`;

export const isWrongCheckCode = (html: string): boolean =>
  html.includes("驗證碼錯誤") || html.includes("Wrong check code");

export const ccxpListingHasCourses = (html: string): boolean | undefined => {
  const doc = parseHTML(html).document;
  const table = Array.from(doc.querySelectorAll("table")).find((node) =>
    (node.textContent?.trim() ?? "").startsWith("科號"),
  );
  if (!table) return undefined;
  const rows = Array.from(table?.querySelectorAll("tr") ?? []);
  return rows.some((row, index) => {
    if (index < 2 || index % 2 !== 0) return false;
    const cells = row.querySelectorAll("td");
    return Boolean(cells[0]?.textContent?.trim());
  });
};

export const shouldSkipUpcomingSemesterScrape = (html: string) =>
  ccxpListingHasCourses(html) === false;

const CHANGE_LOG_PAGE_SIZE = 1_000;
const CHANGE_LOG_MAX_PAGES = 10;
const CHANGE_LOG_INSERT_CHUNK_SIZE = 500;
export const COURSE_CHANGE_LOG_TIMEOUT_MS = 60_000;
const CHANGE_LOG_SELECT = ["raw_id", "semester", ...TRACKED_COURSE_FIELDS].join(
  ",",
);

export const fetchOcrResult = async (acixStore: string): Promise<string> => {
  return await retryWithBackoff(
    async () => {
      const response = await fetch(
        `https://ocr.nthumods.com/?url=https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/JH/mod/auth_img/auth_img.php?ACIXSTORE=${acixStore}&d=3`,
        { headers: { "User-Agent": SCRAPER_USER_AGENT } },
      );
      if (!response.ok) {
        const body = await response.text();
        throw new Error(
          `HTTP ${response.status}: ${response.statusText}; body: ${body.slice(0, 100)}`,
        );
      }
      const text = await response.text();
      if (text.length !== 3) {
        throw new Error(`OCR results are not valid: ${text}`);
      }
      return text;
    },
    3,
    2000,
    "OCR results",
  );
};

const readExistingCourseRows = async (
  supabase: ReturnType<typeof createSupabaseClient>,
  semester: string,
): Promise<CourseSnapshot[]> => {
  const rows: CourseSnapshot[] = [];

  for (let offset = 0; ; offset += CHANGE_LOG_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("courses")
      .select(CHANGE_LOG_SELECT)
      .eq("semester", semester)
      .order("raw_id", { ascending: true })
      .range(offset, offset + CHANGE_LOG_PAGE_SIZE - 1);

    if (error)
      throw new Error(`Failed to read previous courses: ${error.message}`);

    rows.push(...((data ?? []) as unknown as CourseSnapshot[]));
    if (!data || data.length < CHANGE_LOG_PAGE_SIZE) break;
  }

  return rows;
};

const readPreviouslyRemovedIds = async (
  supabase: ReturnType<typeof createSupabaseClient>,
  semester: string,
): Promise<Set<string>> => {
  const latestKindById = new Map<string, string>();

  for (let page = 0; page < CHANGE_LOG_MAX_PAGES; page++) {
    const offset = page * CHANGE_LOG_PAGE_SIZE;
    const { data, error } = await supabase
      .from("course_changes")
      .select("raw_id, kind, detected_at")
      .eq("semester", semester)
      .in("kind", ["removed", "reappeared"])
      .order("detected_at", { ascending: false })
      .range(offset, offset + CHANGE_LOG_PAGE_SIZE - 1);

    if (error)
      throw new Error(
        `Failed to read previous course changes: ${error.message}`,
      );

    for (const row of data ?? []) {
      if (!latestKindById.has(row.raw_id)) {
        latestKindById.set(row.raw_id, row.kind);
      }
    }
    if (!data || data.length < CHANGE_LOG_PAGE_SIZE) break;

    if (page === CHANGE_LOG_MAX_PAGES - 1) {
      console.warn(
        `Course change history lookup reached the ${CHANGE_LOG_MAX_PAGES}-page cap for ${semester}`,
      );
    }
  }

  return new Set(
    [...latestKindById]
      .filter(([, kind]) => kind === "removed")
      .map(([rawId]) => rawId),
  );
};

const recordCourseChanges = async (
  supabase: ReturnType<typeof createSupabaseClient>,
  semester: string,
  currentRows: Course[],
  detectedAt: string,
): Promise<void> => {
  const previousRows = await readExistingCourseRows(supabase, semester);
  if (previousRows.length === 0) return;

  const previouslyRemovedIds = await readPreviouslyRemovedIds(
    supabase,
    semester,
  );
  const activePreviousRows = previousRows.filter(
    (course) => !previouslyRemovedIds.has(course.raw_id),
  );

  if (!isCompleteCourseSnapshot(activePreviousRows, currentRows)) {
    console.warn(
      `Skipping course removals for ${semester}: current snapshot has ${currentRows.length} rows, previous snapshot had ${activePreviousRows.length}`,
    );
  }

  const changes = diffCourseRows(
    activePreviousRows,
    currentRows as unknown as CourseSnapshot[],
    { previouslyRemovedIds },
  );
  for (
    let offset = 0;
    offset < changes.length;
    offset += CHANGE_LOG_INSERT_CHUNK_SIZE
  ) {
    const chunk = changes
      .slice(offset, offset + CHANGE_LOG_INSERT_CHUNK_SIZE)
      .map((change) => ({ ...change, detected_at: detectedAt }));
    const { error } = await supabase.from("course_changes").insert(chunk);
    if (error) {
      console.error(
        `Failed to insert course change log chunk ${Math.floor(offset / CHANGE_LOG_INSERT_CHUNK_SIZE) + 1}:`,
        error,
      );
    }
  }
};

class CourseChangeLogTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Course change logging timed out after ${timeoutMs}ms`);
    this.name = "CourseChangeLogTimeoutError";
  }
}

const withTimeout = async <T>(
  operation: Promise<T>,
  timeoutMs: number,
): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new CourseChangeLogTimeoutError(timeoutMs)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
};

export interface CourseSyncOptions {
  changeLogTimeoutMs?: number;
}

const upsertCourses = async (
  supabase: ReturnType<typeof createSupabaseClient>,
  normalizedCourses: Course[],
): Promise<void> => {
  // Update supabase with retry logic - split array into chunks of 500
  const chunked = normalizedCourses.reduce((acc, cur, i) => {
    const index = Math.floor(i / 500);
    acc[index] = acc[index] || [];
    acc[index].push(cur);
    return acc;
  }, [] as Course[][]);

  let successfulChunks = 0;
  for (const chunk of chunked) {
    try {
      await retryWithBackoff(
        async () => {
          const { error } = await supabase.from("courses").upsert(chunk);
          if (error) throw new Error(`Supabase error: ${error.message}`);
        },
        3,
        2000,
        `database chunk ${successfulChunks + 1}/${chunked.length}`,
      );
      successfulChunks++;
    } catch (error) {
      console.error(
        `Failed to upsert chunk ${successfulChunks + 1}/${chunked.length}:`,
        error,
      );
      // Continue with other chunks instead of failing completely
    }
  }

  console.log(
    `Successfully saved ${successfulChunks}/${chunked.length} chunks to database`,
  );
};

export const syncCourseRows = async (
  supabase: ReturnType<typeof createSupabaseClient>,
  semester: string,
  normalizedCourses: Course[],
  options: CourseSyncOptions = {},
): Promise<void> => {
  const timeoutMs = options.changeLogTimeoutMs ?? COURSE_CHANGE_LOG_TIMEOUT_MS;
  const detectedAt = new Date().toISOString();
  try {
    await withTimeout(
      recordCourseChanges(supabase, semester, normalizedCourses, detectedAt),
      timeoutMs,
    );
  } catch (error) {
    if (error instanceof CourseChangeLogTimeoutError) {
      console.warn(`${error.message}; continuing with the course upsert`);
    } else {
      console.error(
        "Course change logging failed; continuing with the course upsert:",
        error,
      );
    }
  }

  await upsertCourses(supabase, normalizedCourses);
};

const openCourseSession = async () => {
  // Fetch landing page with retry
  const landingPageRes = await retryWithBackoff(
    async () => {
      const response = await fetch(
        "https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/JH/6/6.2/6.2.9/JH629001.php",
        { headers: { "User-Agent": SCRAPER_USER_AGENT } },
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      return response
        .arrayBuffer()
        .then((arrayBuffer) =>
          new TextDecoder("big5").decode(new Uint8Array(arrayBuffer)),
        );
    },
    3,
    1000,
    "landing page",
  );

  // search for the ACIXSTORE
  const acixStoreRegex = /auth_img\.php\?ACIXSTORE=([a-zA-Z0-9]+)/;
  const acixStoreMatch = acixStoreRegex.exec(landingPageRes);
  if (!acixStoreMatch) {
    throw new Error("ACIXSTORE not found in landing page");
  }
  const acixStore = acixStoreMatch[1];
  // Fetch OCR results with retry
  const ocrResults = await fetchOcrResult(acixStore);
  return { landingPageRes, acixStore, ocrResults };
};

const parseDepartments = (html: string): Department[] => {
  const webLanding = parseHTML(html).document;

  // Extract department options from the select element
  const selectElement = webLanding.querySelector('select[name="cou_code"]');
  const optionElements = (selectElement?.querySelectorAll("option") ||
    []) as HTMLOptionElement[];

  let departments: Department[] = [];

  console.log(`Found select element: ${!!selectElement}`);
  console.log(`Found ${optionElements.length} option elements`);

  optionElements.forEach((option, index) => {
    const value = option.getAttribute("value");
    const text = option.textContent?.trim();

    // Skip empty values or the first instructional option
    if (
      !value ||
      value === "" ||
      text?.startsWith("開課代號") ||
      text?.includes("請選擇開課代號")
    ) {
      return;
    }

    // Parse the department code and name
    const code = value.trim();

    // Extract Chinese and English names from the text
    if (text) {
      // Split by full-width space (　)
      const parts = text.split("　");

      if (parts.length >= 2) {
        // First part should be the code, second part contains names
        const namesPart = parts[1].trim();

        // Split names part by regular space to separate Chinese and English
        const nameWords = namesPart.split(/\s+/);
        const chineseName = nameWords[0] || "";
        const englishName = nameWords.slice(1).join(" ") || "";

        departments.push({
          code: code,
          name_zh: chineseName,
          name_en: englishName,
        });
      } else {
        // Fallback: if no full-width space, try to parse differently
        const spaceIndex = text.indexOf(" ");
        if (spaceIndex > 0) {
          const chinesePart = text.substring(0, spaceIndex);
          const englishPart = text.substring(spaceIndex + 1).trim();

          departments.push({
            code: code,
            name_zh: chinesePart.replace(code, "").trim(),
            name_en: englishPart,
          });
        } else {
          // Last fallback: just use the text as Chinese name
          departments.push({
            code: code,
            name_zh: text.replace(code, "").trim(),
            name_en: "",
          });
        }
      }
    }
  });

  const skippedDepartments = new Set(["X", "XA", "XZ", "YZ"]);
  // Filter out departments that are in the skipped list
  departments = departments.filter(
    (department) => !skippedDepartments.has(department.code.trim()),
  );

  console.log(`Found ${departments.length} departments`);

  return departments;
};

class WrongCheckCodeError extends Error {
  constructor() {
    super("CCXP rejected the check code");
  }
}

const fetchCourses = async (
  department: Department,
  yearSemester: string,
  { acixStore, ocrResults }: Awaited<ReturnType<typeof openCourseSession>>,
): Promise<string> => {
  const html = await retryWithBackoff(
    async () => {
      const response = await fetch(baseUrl, {
        headers: { "User-Agent": SCRAPER_USER_AGENT },
        body: new URLSearchParams({
          "cache-control": "max-age=0",
          ACIXSTORE: acixStore,
          YS: `${yearSemester.slice(0, 3)}|${yearSemester.slice(3, 5)}`,
          cond: "a",
          cou_code: department.code,
          auth_num: ocrResults,
        }),
        method: "POST",
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const arrayBuffer = await response.arrayBuffer();
      return new TextDecoder("big5").decode(new Uint8Array(arrayBuffer));
    },
    3,
    1500,
    `${department.code} courses`,
  );

  if (isWrongCheckCode(html)) throw new WrongCheckCodeError();
  return html;
};

/**
 * Scrape archived courses from CCXP system
 */
export const scrapeArchivedCourses = async (
  env: SyncEnvironment,
  semester: string,
  options: { skipIfEmpty?: boolean; sessionRetryDelayMs?: number } = {},
): Promise<Course[]> => {
  let session = await openCourseSession();
  const departments = parseDepartments(session.landingPageRes);
  const firstDepartment = departments[0];
  if (!firstDepartment) {
    throw new Error(`No CCXP departments found for ${semester}`);
  }

  const maxSessions = 5;
  let firstDepartmentHtml: string;
  for (let attempt = 1; ; attempt++) {
    try {
      firstDepartmentHtml = await fetchCourses(
        firstDepartment,
        semester,
        session,
      );
      break;
    } catch (error) {
      if (!(error instanceof WrongCheckCodeError)) throw error;
      if (attempt === maxSessions) {
        throw new Error(
          `CCXP rejected the check code after ${maxSessions} sessions for ${semester}`,
        );
      }
      await sleep(options.sessionRetryDelayMs ?? 500);
      session = await openCourseSession();
    }
  }

  if (
    options.skipIfEmpty &&
    shouldSkipUpcomingSemesterScrape(firstDepartmentHtml)
  ) {
    console.log(
      `⏭️ CCXP probe found no ${semester} courses in ${firstDepartment.code}`,
    );
    return [];
  }

  const normalizedCourses: Course[] = [];
  const failedDepartments: string[] = [];
  let successfulDepartments = 0;

  // Process departments sequentially with some concurrency control
  const concurrentBatches = 3; // Process 3 departments at a time
  for (let i = 0; i < departments.length; i += concurrentBatches) {
    const batch = departments.slice(i, i + concurrentBatches);
    const batchPromises = batch.map(async (department) => {
      try {
        console.log(`Scraping ${department.code} ${semester}...`);

        const text =
          department === firstDepartment
            ? firstDepartmentHtml
            : await fetchCourses(department, semester, session);

        const doc = parseHTML(text).document;
        const tables = doc.querySelectorAll("table");
        const table = Array.from(tables).find((n) =>
          (n.textContent?.trim() ?? "").startsWith("科號"),
        ) as HTMLTableElement | undefined;

        const rows = Array.from(table?.querySelectorAll("tr") ?? []);
        const departmentCourses: Course[] = [];

        for (let rowIndex = 2; rowIndex < rows.length; rowIndex += 2) {
          const row = rows[rowIndex];
          const cells = row.querySelectorAll("td") as HTMLTableCellElement[];

          const course_id = cells[0].textContent?.trim() ?? "";
          if (course_id === "") {
            continue;
          }

          // Check if the course is already added
          if (
            normalizedCourses.some((course: any) => course.raw_id === course_id)
          ) {
            continue;
          }

          const normalizedCourse = parseArchivedCourseRow(
            course_id,
            cells,
            rows[rowIndex + 1].querySelectorAll(
              "td",
            )[0] as HTMLTableCellElement,
          ) satisfies Course;
          departmentCourses.push(normalizedCourse);
        }

        // Add successful department courses to the main array
        normalizedCourses.push(...departmentCourses);
        successfulDepartments++;
        console.log(
          `Successfully scraped ${departmentCourses.length} courses from ${department.code}`,
        );
      } catch (error) {
        console.error(`Failed to scrape department ${department.code}:`, error);
        failedDepartments.push(department.code);
        // Continue processing other departments
      }
    });

    await Promise.allSettled(batchPromises);
    console.log(
      `Completed batch ${Math.floor(i / concurrentBatches) + 1}/${Math.ceil(departments.length / concurrentBatches)}`,
    );
  }

  console.log(
    `Successfully scraped ${successfulDepartments}/${departments.length} departments`,
  );
  if (failedDepartments.length > 0) {
    console.warn(`Failed departments: ${failedDepartments.join(", ")}`);
  }
  if (failedDepartments.length === departments.length) {
    throw new Error(`All CCXP department requests failed for ${semester}`);
  }
  console.log(`Found ${normalizedCourses.length} courses in ${semester}`);

  if (normalizedCourses.length === 0) {
    if (options.skipIfEmpty) return normalizedCourses;
    throw new Error(`No CCXP courses found for ${semester}`);
  }

  const supabase = createSupabaseClient(env);
  await syncCourseRows(supabase, semester, normalizedCourses);

  return normalizedCourses;
};

/**
 * Get anonymous ACIX store value
 */
const getAnonACIX = async (): Promise<string> => {
  return await retryWithBackoff(
    async () => {
      const url =
        "https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/JH/6/6.2/6.2.6/JH626001.php";
      const response = await fetch(url, {
        headers: { "User-Agent": SCRAPER_USER_AGENT },
        redirect: "manual",
      });
      const location = response.headers.get("location");
      const ACIXSTORE = location?.split("=")[1];

      if (!ACIXSTORE) {
        throw new Error("ACIXSTORE not found in redirect location");
      }

      return ACIXSTORE;
    },
    3,
    1000,
    "anonymous ACIX",
  );
};

/**
 * Download PDF from URL and upload to storage
 */
const downloadPDF = async (
  env: SyncEnvironment,
  url: string,
  c_key: string,
): Promise<boolean> => {
  try {
    const file = await retryWithBackoff(
      async () => {
        const response = await fetch(url, {
          headers: { "User-Agent": SCRAPER_USER_AGENT },
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const arrayBuffer = await response.arrayBuffer();
        return Buffer.from(arrayBuffer);
      },
      3,
      2000,
      `PDF download ${c_key}`,
    );

    const supabase = createSupabaseClient(env);
    await retryWithBackoff(
      async () => {
        const { error } = await supabase.storage
          .from("syllabus")
          .upload(c_key + ".pdf", file, {
            cacheControl: (60 * 60 * 24 * 30).toString(), // cache the file for 30days
            upsert: true,
            contentType: "application/pdf",
          });
        if (error) throw new Error(`Storage error: ${error.message}`);
      },
      3,
      1500,
      `PDF upload ${c_key}`,
    );

    console.log(`Successfully uploaded PDF for ${c_key}`);
    return true;
  } catch (error) {
    console.error(`Failed to download/upload PDF for ${c_key}:`, error);
    return false;
  }
};

/**
 * CCXP syllabus sections are tables whose `class1` header row names the
 * section ("課程簡述 (Brief course description)", "課程大綱 (Syllabus)") and
 * whose `class2` cell holds the text. Find them by heading, not by table
 * position: the page gained and lost tables over time (the brief moved from
 * table 4 to table 2 in late 2026), and a fixed index silently wrote empty
 * syllabi for whole semesters (#1117).
 */
const findSyllabusSection = (doc: Document, heading: string) =>
  Array.from(doc.querySelectorAll("table"))
    .find((table) =>
      table.querySelector(".class1")?.textContent?.includes(heading),
    )
    ?.querySelector(".class2") ?? null;

export function parseSyllabusMarkup(html: string): {
  brief: string | null;
  keywords: string | null;
  content: string | null;
  pdfHref: string | null;
} | null {
  const doc = parseHTML(html).document as unknown as Document;
  const briefCell = findSyllabusSection(doc, "課程簡述");
  const contentCell = findSyllabusSection(doc, "課程大綱");
  // Changed or error markup: report it instead of returning empty fields that
  // would overwrite a good syllabus.
  if (!briefCell || !contentCell) return null;
  const contentText = contentCell.textContent ?? null;
  const containsPdfMarker =
    contentText?.includes("觀看上傳之檔案(.pdf)") ?? false;
  const pdfHref = containsPdfMarker
    ? (contentCell.querySelector("a")?.getAttribute("href") ?? null)
    : null;

  return {
    brief: briefCell.textContent ?? null,
    keywords: contentCell.querySelector("p")?.textContent ?? null,
    content: containsPdfMarker ? null : contentText,
    pdfHref,
  };
}

export const isSyllabusPdfAvailable = (
  pdfHref: string | null,
  uploadSucceeded: boolean,
) => Boolean(pdfHref && uploadSucceeded);

/**
 * Parse content from syllabus HTML
 */
const parseContent = async (
  env: SyncEnvironment,
  html: string,
  c_key: string,
) => {
  console.log("parsing " + c_key);
  const parsed = parseSyllabusMarkup(html);
  if (!parsed) throw new Error("Syllabus section markup was not found");
  const uploadSucceeded = parsed.pdfHref
    ? await downloadPDF(
        env,
        new URL(parsed.pdfHref, "https://www.ccxp.nthu.edu.tw").toString(),
        c_key,
      )
    : false;

  return {
    brief: parsed.brief,
    keywords: parsed.keywords,
    content: parsed.content,
    hasFile: isSyllabusPdfAvailable(parsed.pdfHref, uploadSucceeded),
  };
};

/**
 * Scrape syllabus data for courses
 */
export const scrapeSyllabus = async (
  env: SyncEnvironment,
  semester: string,
  cachedCourses?: Course[],
): Promise<void> => {
  const fetchCourses = async () => {
    return await retryWithBackoff(
      async () => {
        const supabase = createSupabaseClient(env);
        const { data, error } = await supabase
          .from("courses")
          .select("*")
          .eq("semester", semester)
          .order("raw_id", { ascending: true });
        if (error) throw new Error(`Supabase error: ${error.message}`);
        return data;
      },
      3,
      2000,
      "course fetch",
    );
  };

  const ACIXSTORE = await getAnonACIX();
  const baseURL = `https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/JH/common/Syllabus/1.php?ACIXSTORE=${ACIXSTORE}&c_key=`;

  const fetchSyllabusHTML = async (c_key: string) => {
    return await retryWithBackoff(
      async () => {
        const response = await fetch(baseURL + encodeURIComponent(c_key), {
          headers: { "User-Agent": SCRAPER_USER_AGENT },
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const arrayBuffer = await response.arrayBuffer();
        return new TextDecoder("big5").decode(new Uint8Array(arrayBuffer));
      },
      3,
      1500,
      `syllabus HTML ${c_key}`,
    ).catch((error) => {
      console.error(
        `Failed to fetch syllabus for ${c_key} after retries:`,
        error,
      );
      return ""; // Return empty string to continue processing other courses
    });
  };

  const courses = cachedCourses ?? (await fetchCourses());
  let processedCount = 0;
  let failedCount = 0;

  const processCourse = async (course: any) => {
    const { raw_id } = course;
    // skip YZ courses
    if (raw_id.slice(5, 7) === "YZ") return;

    try {
      const html = await fetchSyllabusHTML(raw_id);
      if (!html) {
        failedCount++;
        return; // Skip if HTML fetch failed
      }

      const {
        brief: _brief,
        keywords,
        content: _content,
        hasFile,
      } = await parseContent(env, html, raw_id);

      // sanitize brief and content to remove all <x> instances
      const brief = _brief?.replace(/<[^>]*>/g, "").trim() || null;
      const content = _content?.replace(/<[^>]*>/g, "").trim() || null;

      const supabase = createSupabaseClient(env);
      await retryWithBackoff(
        async () => {
          const { error } = await supabase.from("course_syllabus").upsert({
            raw_id,
            brief,
            keywords: keywords?.split(",") ?? [],
            content,
            has_file: hasFile,
            updated_at: new Date().toISOString(),
          });

          if (error) throw new Error(`Supabase error: ${error.message}`);
        },
        3,
        1000,
        `syllabus upsert ${raw_id}`,
      );

      processedCount++;
      console.log(`Scraped ${raw_id} (${processedCount}/${courses.length})`);
    } catch (error) {
      console.error(`Failed to process course ${raw_id}:`, error);
      failedCount++;
    }
  };

  // Process courses with concurrency limit and better error handling
  const concurrencyLimit = 30; // Reduced from 50 to be more conservative
  for (let i = 0; i < courses.length; i += concurrencyLimit) {
    const batch = courses.slice(i, i + concurrencyLimit);
    const batchPromises = batch.map((course) => processCourse(course));
    await Promise.allSettled(batchPromises);

    console.log(
      `Completed batch ${Math.floor(i / concurrencyLimit) + 1}/${Math.ceil(courses.length / concurrencyLimit)}`,
    );

    // Add a small delay between batches to avoid overwhelming the server
    if (i + concurrencyLimit < courses.length) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  console.log(
    `Scraped syllabus for ${processedCount}/${courses.length} courses in semester ${semester}`,
  );
  if (failedCount > 0) {
    console.warn(`Failed to process ${failedCount} courses`);
  }
};
