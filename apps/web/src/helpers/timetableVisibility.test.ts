import { normalizeTaSlots, coursePeriods } from "./taSlots";
import { expect, test } from "bun:test";
import {
  normalizeCourseFlags,
  pruneCourseFlags,
  isTaCourse,
  setTaCourse,
  timetableCredits,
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
  expect(isTaCourse("b", marked)).toBe(false);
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

test("TA selections retain only valid, scheduled periods for marked courses", () => {
  const flags = { a: true, b: true, c: true } as const;
  const slots = normalizeTaSlots(
    { a: ["R6", "M7", "M7", "T1", "X2", 5, "Mn"], b: [], c: "M7", d: ["T1"] },
    flags,
  );
  expect(slots).toEqual({ a: ["Mn", "M7", "T1", "R6"] });
  const times = ["R6 M7M8", "M7"];
  expect(coursePeriods(times)).toEqual(["M7", "M8", "R6"]);
  expect(normalizeTaSlots(slots, flags, [{ raw_id: "a", times }])).toEqual({
    a: ["M7", "R6"],
  });
  expect(
    normalizeTaSlots(slots, pruneCourseFlags(flags, { sem: ["b"] })),
  ).toEqual({});
  expect(
    setTaCourse("a", false, { taCourses: flags, taSlots: slots }).taSlots,
  ).toEqual({});
  expect(
    normalizeTaSlots(slots, flags, [{ raw_id: "a", times: ["M8"] }]),
  ).toEqual({});
});
