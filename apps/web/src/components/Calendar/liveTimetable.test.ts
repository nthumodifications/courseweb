import { test, expect } from "bun:test";
import { fromTaipeiDateKey, formatTaipei } from "@/helpers/dates";
import { eventsToDisplay } from "./calendar_utils";
import { customEvents, liveOccurrences } from "./liveTimetable";
import { displayTaEvent } from "./taEvents";
import type { CalendarEventInternal } from "./calendar.types";

const day = fromTaipeiDateKey;
const series: CalendarEventInternal = {
  id: "original",
  courseId: "11510CS",
  title: "Lab",
  location: "DELTA",
  color: "var(--primary)",
  tag: "course",
  allDay: false,
  start: new Date("2026-09-07T00:00Z"),
  end: new Date("2026-09-07T01:50Z"),
  repeat: { type: "weekly", interval: 1, mode: "count", value: 4 },
  actualEnd: null,
};
const render = (copies: CalendarEventInternal[] = [], closed: string[] = []) =>
  liveOccurrences(
    [series],
    copies,
    day("2026-09-01"),
    day("2026-10-01"),
    closed,
  );
const dates = (events: CalendarEventInternal[]) =>
  events.map((e) => formatTaipei(e.start, "MM-dd"));
test("copy matches by course and occurrence despite changed name and id, respecting exceptions", () => {
  const copy = {
    ...series,
    id: "legacy",
    title: "edited",
    excludedDates: [new Date("2026-09-13T16:00Z")],
    repeat: { ...series.repeat!, value: 2 },
  };
  expect(dates(render([copy]))).toEqual(["09-14", "09-21", "09-28"]);
  expect(copy.title).toBe("edited");
  expect(render([{ ...copy, courseId: "another" }])).toHaveLength(4);
});
test("a different slot on the same day is retained, a moved original still matches", () => {
  const copy = {
    ...series,
    start: new Date("2026-09-07T06:00Z"),
    end: new Date("2026-09-07T08:00Z"),
    repeat: null,
  };
  expect(render([{ ...copy, id: "afternoon" }])).toHaveLength(4);
  expect(render([copy])).toHaveLength(3);
});
test("holiday dates come from the API and live classes stay read-only", () => {
  const result = render([], ["2026-09-07", "2026-09-21"]);
  expect(dates(result)).toEqual(["09-14", "09-28"]);
  expect(result[0]).toMatchObject({
    readonly: true,
    location: series.location,
    color: series.color,
    repeat: null,
  });
});
test("only the selected Taipei period is TA", () => {
  const parts = displayTaEvent(series, {
    taCourses: { "11510CS": true },
    taSlots: { "11510CS": ["M2"] },
  });
  const list = liveOccurrences(
    parts,
    [],
    day("2026-09-07"),
    day("2026-09-07"),
    [],
  );
  expect(list.map((e) => e.isTa)).toEqual([false, true]);
  expect(
    liveOccurrences(parts, [series], day("2026-09-07"), day("2026-09-07"), []),
  ).toEqual([]);
});
test("weekly freeform times respect semester bounds, dated talks occur once even outside the term", () => {
  const item = {
    id: "custom-1",
    title: "Lab",
    venue: "Hall",
    note: "Room",
    color: "var(--primary)",
    slots: [{ day: 0, start: "07:37", end: "08:05" }],
  };
  const events = customEvents({
    "11510": [item, { ...item, id: "custom-talk-9", date: "2027-01-04" }],
  });
  const shown = eventsToDisplay(events, day("2026-09-01"), day("2027-02-01"));
  expect(shown).toHaveLength(17);
  expect(
    shown
      .map((e) => formatTaipei(e.displayStart, "MM-dd HH:mm"))
      .filter((_, i) => [0, 15, 16].includes(i)),
  ).toEqual(["09-07 07:37", "12-21 07:37", "01-04 07:37"]);
  expect(shown.at(-1)).toMatchObject({
    sourceId: "talks",
    details: "Room",
    location: "Hall",
    readonly: true,
  });
});
