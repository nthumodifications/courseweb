import { describe, expect, test } from "bun:test";
import { COURSE_INSTRUCTOR_SEPARATOR, decodeCourseText } from "./course-text";

describe("course text display helpers", () => {
  test("decodes named and numeric HTML entities as plain text", () => {
    expect(
      decodeCourseText("A&amp;B &lt;tag&gt; &quot;quoted&quot; &#39; &#x41;"),
    ).toBe('A&B <tag> "quoted" \' A');
  });

  test("normalizes non-breaking space entities and U+00A0 to regular spaces", () => {
    expect(decodeCourseText("Introduction&#160;to&#160;Sociology")).toBe(
      "Introduction to Sociology",
    );
    expect(decodeCourseText("Wang,&nbsp;Po-Chiun&#xA0;\u00A0PhD")).toBe(
      "Wang, Po-Chiun  PhD",
    );
  });

  test("uses a spaced separator between course titles and instructors", () => {
    expect(COURSE_INSTRUCTOR_SEPARATOR).toBe(" - ");
  });
});
