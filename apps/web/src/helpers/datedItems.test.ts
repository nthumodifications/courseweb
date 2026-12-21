import { test, expect } from "bun:test";
import { datedEvents, appendDatedItems } from "./datedItems";
import { createTimetableFromCustomItems } from "./timetable";
import { normalizeCustomTimetableItem } from "@/hooks/syncedStorage";
const item = {
  id: "talk",
  title: "Optics, lasers",
  date: "2026-12-24",
  color: "primary",
  slots: [{ day: 3, start: "14:20", end: "15:30" }],
};
test("only the Monday-Sunday week containing the talk gets a block", () => {
  for (const day of ["21", "24", "27"])
    expect(
      createTimetableFromCustomItems([item], "2026-12-" + day)[0].dayOfWeek,
    ).toBe(3);
  for (const day of ["20", "28"])
    expect(createTimetableFromCustomItems([item], "2026-12-" + day)).toEqual(
      [],
    );
  expect(
    normalizeCustomTimetableItem({ ...item, date: "2026-02-30" }),
  ).toBeNull();
});
test("calendar and agenda get a single Taipei occurrence without recurrence", () => {
  const events = datedEvents([item, { ...item, date: undefined }]);
  expect(events).toHaveLength(1);
  expect(events[0].repeat).toBeNull();
  expect(events[0].start.toISOString()).toBe("2026-12-24T06:20:00.000Z");
});
test("ICS preserves the existing calendar and escapes event text", () => {
  const text = appendDatedItems("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", [item]);
  expect(text).toContain("DTEND:20261224T073000Z");
  expect(text).toContain("SUMMARY:Optics\\, lasers");
  expect(text).not.toContain("RRULE");
  expect(text).toEndWith("END:VEVENT\r\nEND:VCALENDAR\r\n");
});
