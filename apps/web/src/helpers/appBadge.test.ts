import { expect, test } from "bun:test";
import { remainingClasses } from "./appBadge";
import type { MinimalCourse } from "@/types/courses";

const course = { raw_id: "cs", times: ["M1M2"] } as MinimalCourse;
const monday = (time: string) => new Date("2026-12-21T" + time + "+08:00");
const calculate = (time: string, hidden = false, split = false) =>
  remainingClasses(monday(time), [course], [], {
    hiddenCourses: { cs: hidden },
    taSlots: split ? { cs: ["M2"] } : {},
  });
test("counts a contiguous class until its exact end, then schedules Taipei midnight", () => {
  expect(calculate("00:00").count).toBe(1);
  expect(calculate("09:49:59")).toEqual({ count: 1, next: +monday("09:50") });
  expect(calculate("09:50")).toEqual({
    count: 0,
    next: +new Date("2026-12-21T16:00Z"),
  });
});
test("hidden courses disappear and TA periods end independently", () => {
  expect(calculate("08:00", true).count).toBe(0);
  expect(calculate("08:00", false, true)).toEqual({
    count: 2,
    next: +monday("08:50"),
  });
  expect(calculate("08:50", false, true).count).toBe(1);
});
test("Sunday counts only scheduled items and preserves custom minutes", () => {
  const now = new Date("2026-12-20T06:00Z");
  const count = (end: string) =>
    remainingClasses(
      now,
      [course],
      [
        {
          id: "custom",
          title: "Study",
          color: "blue",
          slots: [{ day: 6, start: "13:00", end }],
        },
      ],
      { hiddenCourses: {} },
    );
  expect(count("14:07")).toEqual({ count: 1, next: +now + 7 * 60000 });
  expect(count("14:00").count).toBe(0);
});
