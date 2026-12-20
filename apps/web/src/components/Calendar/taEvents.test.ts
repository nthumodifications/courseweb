import { expect, test } from "bun:test";
import { displayTaEvent } from "./taEvents";

test("partial TA display splits Taipei periods without changing the stored event", () => {
  const event = {
    id: "a",
    courseId: "a",
    title: "Lab",
    tag: "course",
    color: "red",
    allDay: false,
    start: new Date("2026-10-05T06:20Z"),
    end: new Date("2026-10-05T09:20Z"),
    repeat: null,
    actualEnd: null,
  };
  const parts = displayTaEvent(event, {
    taCourses: { a: true },
    taSlots: { a: ["M7", "M8"] },
  });
  expect(
    parts.map((p) => [
      p.isTa,
      p.start.toISOString().slice(11, 16),
      p.end.toISOString().slice(11, 16),
    ]),
  ).toEqual([
    [false, "06:20", "07:10"],
    [true, "07:30", "09:20"],
  ]);
  expect(event.end.getUTCHours()).toBe(9);
});
