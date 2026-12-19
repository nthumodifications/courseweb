import { expect, test } from "bun:test";
import {
  normalizeCourseFlags,
  pruneCourseFlags,
  isTaCourse,
  setTaCourse,
  timetableCredits,
  timetableTitle,
} from "./timetableVisibility";

test("TA flags accept only true and survive only while scheduled", () => {
  const flags = normalizeCourseFlags({
    a: true,
    b: false,
    c: "true",
    d: true,
    e: true,
  });
  expect(flags).toEqual({ a: true, d: true, e: true });
  expect(pruneCourseFlags(flags, { "11420": ["a"], "11510": ["d"] })).toEqual({
    a: true,
    d: true,
  });
});
test("marking and unmarking a hidden class changes neither visibility nor the input", () => {
  const prefs = { hiddenCourses: { a: true }, taCourses: {} };
  const marked = setTaCourse("a", true, prefs);
  expect(isTaCourse("a", prefs)).toBe(false);
  expect(isTaCourse("a", marked)).toBe(true);
  expect(marked.hiddenCourses).toEqual({ a: true });
  expect(timetableTitle("Lab", "a", marked)).toBe("(TA) Lab");
  expect(timetableTitle("Lab", "b", marked)).toBe("Lab");
  expect(setTaCourse("a", false, marked)).toEqual(prefs);
});
test("credits count hidden enrolled courses and exclude TA courses", () => {
  const prefs = { hiddenCourses: { b: true }, taCourses: { a: true as const } };
  expect(
    timetableCredits(
      [
        { raw_id: "a", credits: 3 },
        { raw_id: "b", credits: 2 },
      ],
      prefs,
    ),
  ).toEqual({ totalCredits: 2, taCount: 1 });
});
