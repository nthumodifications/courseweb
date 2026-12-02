import { describe, expect, test } from "bun:test";
import {
  cleanCourseRow,
  cleanCourseText,
  cleanNullableCourseText,
  cleanCourseTextArray,
  cleanScrapedHtmlText,
  cleanScrapedText,
} from "./course-text";

describe("cleanCourseText", () => {
  test("replaces &#160;, &#xA0;, &nbsp;, and U+00A0 with regular spaces", () => {
    expect(cleanCourseText("Introduction&#160;to&#160;Sociology")).toBe(
      "Introduction to Sociology",
    );
    expect(cleanCourseText("Wang,&nbsp;Ming&#xA0;Jr.\u00a0")).toBe(
      "Wang, Ming Jr. ",
    );
  });

  test("decodes standard and double-encoded HTML entities", () => {
    expect(cleanCourseText("FPGA Architecture &amp; CAD")).toBe(
      "FPGA Architecture & CAD",
    );
    expect(cleanCourseText("A &amp;#160; B")).toBe("A   B");
  });
});

describe("cleanCourseRow", () => {
  test("cleans text and array fields while preserving null values", () => {
    const cleaned = cleanCourseRow({
      raw_id: "11510SOC 101000",
      name_zh: "社會學&#160;導論",
      name_en: "Introduction&#160;to&#160;Sociology &amp; Culture",
      teacher_zh: ["王&#160;小明"],
      teacher_en: null,
      venues: ["人社院&nbsp;C310"],
      restrictions: "限大學部&#160;2年級",
      note: "R&amp;D&#160;Course",
    });

    expect(cleaned).toEqual({
      raw_id: "11510SOC 101000",
      name_zh: "社會學 導論",
      name_en: "Introduction to Sociology & Culture",
      teacher_zh: ["王 小明"],
      teacher_en: null,
      venues: ["人社院 C310"],
      restrictions: "限大學部 2年級",
      note: "R&D Course",
    });
  });
});

test.each([
  ["", ""],
  ["  plain text\nnext line  ", "  plain text\nnext line  "],
  [
    "A&amp;B &lt;tag&gt; &quot;quoted&quot; &#39; &#x41;",
    `A&B <tag> "quoted" ' A`,
  ],
  ["&eacute; &copy; &#x1F600;", "é © 😀"],
  ["&unknown; &#xyz;", "&unknown; &#xyz;"],
  ["&#1114112; &#x110000;", "\uFFFD \uFFFD"],
  ["&amp;amp;#160;", " "],
  ["&amp;amp;amp;#160;", "&#160;"],
])("cleans plain course text %j", (input, expected) => {
  expect(cleanCourseText(input)).toBe(expected);
});

test("nullable and array helpers preserve missing values without mutating arrays", () => {
  expect(cleanNullableCourseText(null)).toBeNull();
  expect(cleanNullableCourseText(undefined)).toBeUndefined();
  expect(cleanNullableCourseText("A&#160;B")).toBe("A B");
  expect(cleanCourseTextArray(null)).toBeNull();
  expect(cleanCourseTextArray(undefined)).toBeUndefined();
  expect(cleanCourseTextArray([])).toEqual([]);
  const values = Object.freeze(["A&#160;B", "C"]);
  expect(cleanCourseTextArray(values)).toEqual(["A B", "C"]);
  expect(values).toEqual(["A&#160;B", "C"]);
});

test("scraped text trims only at ingestion and strips source markup before decoding", () => {
  expect(cleanScrapedText(" \u00a0A&amp;B\n ")).toBe("A&B");
  expect(cleanScrapedHtmlText(" <b>A&amp;B</b> &lt;tag&gt; ")).toBe(
    "A&B <tag>",
  );
});

test("course rows retain identity when unchanged and never mutate source data", () => {
  const row = Object.freeze({
    name_zh: "Plain",
    teacher_en: Object.freeze(["Teacher"]),
    venues: null,
  });
  expect(cleanCourseRow(row)).toBe(row);
  const dirty = Object.freeze({
    ...row,
    name_zh: "A&#160;B",
    teacher_en: Object.freeze(["A&amp;B", null, 123]),
    raw_id: "ID&amp;",
    times: ["M1"],
  });
  const cleaned = cleanCourseRow(dirty);
  expect(cleaned).not.toBe(dirty);
  expect(cleaned.name_zh).toBe("A B");
  expect(cleaned.teacher_en).toEqual(["A&B", null, 123]);
  expect(dirty.teacher_en).toEqual(["A&amp;B", null, 123]);
  expect(cleaned.raw_id).toBe(dirty.raw_id);
  expect(cleaned.times).toBe(dirty.times);
  expect(cleaned.venues).toBeNull();
});

test("cleans all course text fields", () => {
  const fields = [
    "name_zh",
    "name_en",
    "ge_target",
    "ge_type",
    "restrictions",
    "note",
    "closed_mark",
  ];
  const arrayFields = [
    "teacher_zh",
    "teacher_en",
    "venues",
    "cross_discipline",
    "first_specialization",
    "second_specialization",
    "compulsory_for",
    "elective_for",
  ];
  const entries = [
    ...fields.map((field) => [field, "A&#160;B"]),
    ...arrayFields.map((field) => [field, ["A&#160;B"]]),
  ];
  const cleaned = cleanCourseRow(Object.fromEntries(entries));
  for (const field of fields) expect(cleaned[field]).toBe("A B");
  for (const field of arrayFields) expect(cleaned[field]).toEqual(["A B"]);
});
