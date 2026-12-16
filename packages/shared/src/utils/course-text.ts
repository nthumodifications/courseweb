import { decode } from "html-entities";

/** Decode up to three encoding layers and normalize NBSP for plain-text display.
 * This does not sanitize HTML; render the result as text, never as markup.
 */
export const cleanCourseText = (value: string): string => {
  if (!value.includes("&")) return value.replace(/\u00a0/g, " ");

  let decoded = value;
  for (let pass = 0; pass < 3; pass += 1) {
    const next = decode(decoded);
    if (next === decoded) break;
    decoded = next;
  }
  return decoded.replace(/\u00a0/g, " ");
};

/** Clean registrar text nodes, trimming whitespace at the ingestion boundary. */
export const cleanScrapedText = (value: string): string =>
  cleanCourseText(value).trim();

/** Strip source HTML before decoding so escaped literal tags remain plain text. */
export const cleanScrapedHtmlText = (value: string): string =>
  cleanScrapedText(value.replace(/<[^>]*>/g, ""));

export const cleanNullableCourseText = <T extends string | null | undefined>(
  value: T,
): T => (typeof value === "string" ? (cleanCourseText(value) as T) : value);

export const cleanCourseTextArray = <
  T extends readonly string[] | null | undefined,
>(
  values: T,
): T =>
  Array.isArray(values)
    ? (values.map((item) => cleanCourseText(item)) as unknown as T)
    : values;

const COURSE_STRING_FIELDS = [
  "name_zh",
  "name_en",
  "ge_target",
  "ge_type",
  "restrictions",
  "note",
  "closed_mark",
] as const;

const COURSE_STRING_ARRAY_FIELDS = [
  "teacher_zh",
  "teacher_en",
  "venues",
  "cross_discipline",
  "first_specialization",
  "second_specialization",
  "compulsory_for",
  "elective_for",
] as const;

/** Clean HTML entities and non-breaking spaces across a course row's text fields. */
export const cleanCourseRow = <T extends Record<string, unknown>>(
  row: T,
): T => {
  let changed = false;
  const next: Record<string, unknown> = { ...row };

  for (const field of COURSE_STRING_FIELDS) {
    const value = next[field];
    if (typeof value === "string") {
      const cleaned = cleanCourseText(value);
      if (cleaned !== value) {
        next[field] = cleaned;
        changed = true;
      }
    }
  }

  for (const field of COURSE_STRING_ARRAY_FIELDS) {
    const value = next[field];
    if (Array.isArray(value)) {
      let arrayChanged = false;
      const cleanedArray = value.map((item) => {
        if (typeof item !== "string") return item;
        const cleaned = cleanCourseText(item);
        if (cleaned !== item) arrayChanged = true;
        return cleaned;
      });
      if (arrayChanged) {
        next[field] = cleanedArray;
        changed = true;
      }
    }
  }

  return changed ? (next as T) : row;
};

/** The parts of a table cell the archived-course parser reads (DOM or linkedom). */
/** Full-width ASCII and the ideographic space to half-width (the scraper's rule, broader than characters.ts). */
const scrapedToHalfWidth = (str: string): string =>
  str
    .replace(/[\uff01-\uff5e]/g, (char) =>
      String.fromCodePoint(char.codePointAt(0)! - 0xfee0),
    )
    .replaceAll("\u3000", " ");

export type ScrapedCell = { textContent: string | null; innerHTML: string };

/**
 * Parse one course from the archived course list: `cells` is the course row and
 * `nextRowFirstCell` the first cell of the row under it (compulsory/elective notes).
 * Shared by the API's scheduled scraper and tools/data-sync.
 */
export const parseArchivedCourseRow = (
  course_id: string,
  cells: readonly ScrapedCell[],
  nextRowFirstCell: ScrapedCell,
) => {
  const course_name = cells[1].innerHTML
    .split(/<br\s*\/?>/i)
    .map((text) => cleanScrapedHtmlText(text));
  const course_name_zh = course_name[0];
  const course_name_en = course_name[1];
  const course_ge_type = course_name[2];

  const credit = cleanScrapedText(cells[2].textContent ?? "") || "0";

  const time: string[] = [];
  const cleanedTime = cleanScrapedText(cells[3].textContent ?? "");
  if (cleanedTime) {
    time.push(cleanedTime);
  }

  const venues: string[] = [];
  const cleanedVenue = cleanScrapedText(
    cells[4].textContent?.split("／")[0] ?? "",
  );
  if (cleanedVenue) {
    venues.push(cleanedVenue);
  }

  const teacher_en: string[] = [];
  const teacher_zh: string[] = [];
  const teacher_names = cells[5].innerHTML
    .split(/<br\s*\/?>/i)
    .map((text) => cleanScrapedHtmlText(text));

  teacher_names.forEach((name, index) => {
    if (index % 2 === 0) {
      teacher_zh.push(name);
    } else {
      teacher_en.push(name);
    }
  });

  let reserve = 0;
  const size_limit = cleanScrapedText(cells[6].textContent ?? "");
  if (size_limit.includes("新生保留")) {
    reserve = Number.parseInt(
      size_limit.split("新生保留")[1].replace("人", ""),
      10,
    );
  }

  const note = cleanScrapedText(cells[7].textContent ?? "");
  const normalizedNote = scrapedToHalfWidth(note);

  let course_restriction = "";
  const cross_discipline: string[] = [];
  const first_specialty: string[] = [];
  const second_specialty: string[] = [];
  let remark = "";

  const note_html = cells[7].innerHTML.split(/<br\s*\/?>/i);

  note_html.forEach((text: string) => {
    if (text.includes('<font color="black">')) {
      const cleanedText = cleanScrapedHtmlText(text);

      course_restriction = cleanedText;
    } else if (text.includes('<font color="blue">')) {
      const cleanedText = cleanScrapedHtmlText(text);

      cleanedText.split("/").forEach((text: string) => {
        cross_discipline.push(text.replace("(跨領域)", "").trim());
      });
    } else if (text.includes('<font color="#5F04B4">')) {
      const cleanedText = cleanScrapedHtmlText(text);

      cleanedText.split("/").forEach((text: string) => {
        if (text.includes("(第一專長)")) {
          first_specialty.push(text.replace("(第一專長)", "").trim());
        } else if (text.includes("(第二專長)")) {
          second_specialty.push(text.replace("(第二專長)", "").trim());
        }
      });
    } else if (text.includes('<font color="#0404B4">')) {
      const cleanedText = cleanScrapedHtmlText(text);
      // replace empty string case to be ' ' so that it will be exactly
      // the same as sync-courses function
      if (cleanedText !== "") remark = cleanedText;
      else remark = " ";
    }
  });

  const tags = [];
  let weeks = 0;
  if (normalizedNote.includes("16")) {
    weeks = 16;
  } else if (normalizedNote.includes("18")) {
    weeks = 18;
  }
  if (weeks !== 0) tags.push(weeks + "週");

  const hasXClass = normalizedNote.includes("X-Class");
  if (hasXClass) tags.push("X-Class");
  const no_extra_selection = normalizedNote.includes(
    "《不接受加簽 No extra selection》",
  );
  if (no_extra_selection) tags.push("不可加簽");

  const enrollment = cleanScrapedText(cells[8].textContent ?? "");

  // replace empty string case to be ' ' so that it will be exactly
  // the same as sync-courses function
  let object = cleanScrapedText(cells[9].textContent ?? "");
  if (object === "") {
    object = " ";
  }

  const comp: string[] = [];
  const elect: string[] = [];

  const required_optional_note_cell = cleanScrapedText(
    nextRowFirstCell.textContent ?? "",
  ).replace("/", "");
  const required_optional_note = required_optional_note_cell
    ?.split(",")
    .filter((text: string) => text.trim() !== "");

  required_optional_note?.forEach((note: string) => {
    if (note.includes("必修")) {
      comp.push(note.replace("必修", "").trim());
    } else {
      elect.push(note.replace("選修", "").trim());
    }
  });

  const prerequisites = cleanScrapedText(cells[10].textContent ?? "");

  return {
    capacity: Number.parseInt(size_limit, 10),
    course: course_id.slice(9, 13),
    department: course_id.slice(5, 9).trim(),
    semester: course_id.slice(0, 5),
    class: Number.parseInt(course_id.slice(13, 15), 10).toString(),
    name_en: course_name_en,
    name_zh: course_name_zh,
    teacher_en: teacher_en,
    teacher_zh: teacher_zh,
    credits: Number.parseInt(credit, 10),
    reserve: reserve,
    ge_type: course_ge_type,
    ge_target: object,
    language: note.includes("/Offered in English") ? "英" : "中",
    compulsory_for: comp,
    elective_for: elect,
    venues: venues,
    times: time,
    first_specialization: first_specialty,
    second_specialization: second_specialty,
    cross_discipline: cross_discipline,
    tags: tags,
    no_extra_selection: note.includes("《不接受加簽 No extra selection》"),
    note: remark,
    closed_mark: "",
    prerequisites: prerequisites,
    restrictions: course_restriction,
    raw_id: course_id,
    enrolled: Number.parseInt(enrollment, 10) ?? 0,
    updated_at: new Date().toISOString(),
  };
};

export type SyllabusSections = {
  brief: string | null;
  keywords: string | null;
  /** Null when the syllabus is an uploaded PDF instead of text. */
  content: string | null;
  pdfHref: string | null;
  /** The syllabus cell says a PDF was uploaded (its link may be missing). */
  hasPdfMarker: boolean;
};

const SYLLABUS_PDF_MARKER = "觀看上傳之檔案(.pdf)";

/**
 * CCXP syllabus sections are tables whose `class1` header row names the
 * section ("課程簡述 (Brief course description)", "課程大綱 (Syllabus)") and
 * whose `class2` cell holds the text. They are found by heading, not table
 * position: in late 2026 the brief moved from table 4 to table 2, and a fixed
 * index made the nightly sync write empty syllabi for whole semesters (#1117).
 */
const findSyllabusSection = (doc: ParentNode, heading: string) =>
  Array.from(doc.querySelectorAll("table"))
    .find((table) =>
      table.querySelector(".class1")?.textContent?.includes(heading),
    )
    ?.querySelector(".class2") ?? null;

/**
 * Reads a parsed CCXP syllabus page (Syllabus/1.php). Returns null when the
 * sections are missing (changed or error markup), so callers skip the course
 * instead of overwriting a good syllabus with empty fields.
 */
export const parseSyllabusDocument = (
  doc: ParentNode,
): SyllabusSections | null => {
  const briefCell = findSyllabusSection(doc, "課程簡述");
  const contentCell = findSyllabusSection(doc, "課程大綱");
  if (!briefCell || !contentCell) return null;
  const contentText = contentCell.textContent ?? null;
  const hasPdfMarker = contentText?.includes(SYLLABUS_PDF_MARKER) ?? false;
  return {
    brief: briefCell.textContent ?? null,
    keywords: contentCell.querySelector("p")?.textContent ?? null,
    content: hasPdfMarker ? null : contentText,
    pdfHref: hasPdfMarker
      ? (contentCell.querySelector("a")?.getAttribute("href") ?? null)
      : null,
    hasPdfMarker,
  };
};
