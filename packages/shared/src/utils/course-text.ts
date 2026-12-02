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
