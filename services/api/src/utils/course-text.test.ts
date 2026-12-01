import { describe, expect, test } from "bun:test";
import { cleanCourseRow, cleanCourseText } from "./course-text";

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
