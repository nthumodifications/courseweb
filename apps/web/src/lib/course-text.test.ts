import { expect, test } from "bun:test";
import { cleanCourseText } from "@courseweb/shared/course-text";
import { COURSE_INSTRUCTOR_SEPARATOR, decodeCourseText } from "./course-text";

test("course display uses the shared cleaner and a spaced instructor separator", () => {
  expect(decodeCourseText).toBe(cleanCourseText);
  expect(COURSE_INSTRUCTOR_SEPARATOR).toBe(" - ");
});
