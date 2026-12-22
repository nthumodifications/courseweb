import { expect, test } from "bun:test";
import {
  matchesEvent,
  monthSlots,
  nextHalfHour,
  shortcutAllowed,
  snapMinutes,
  timedGroups,
  canEdit,
} from "./calendarLayout";
import { eventsToDisplay, getRepeatDefinitionBefore } from "./calendar_utils";
import { allDayLayout } from "./allDayLayout";
import type { DisplayCalendarEvent } from "./calendar.types";
const day = new Date("2026-12-21T00:00:00+08:00");
const hour = (n: number) => new Date(+day + n * 3600000);
function item(from: number, to: number): DisplayCalendarEvent {
  return {
    id: String(from),
    title: "Design review",
    location: "Library",
    start: hour(from),
    end: hour(to),
    displayStart: hour(from),
    displayEnd: hour(to),
    allDay: false,
    repeat: null,
    actualEnd: hour(to),
    color: "blue",
    tag: "Event",
  };
}
test("next half hour is strictly future, even at midnight rollover", () => {
  expect(nextHalfHour(hour(5.25))).toEqual(hour(5.5));
  expect(nextHalfHour(hour(23.5))).toEqual(hour(24));
  expect(nextHalfHour(hour(23.99))).toEqual(hour(24));
});
test("drag rounds to closest quarter hour", () => {
  expect([0, 7, 8, 23, 1439].map(snapMinutes)).toEqual([0, 0, 15, 30, 1440]);
});
test("overlap chains share lanes and overflow, adjacent intervals reset", () => {
  const groups = timedGroups(
    [item(13, 14), item(9, 11), item(10, 12), item(10.5, 11), item(11, 13)],
    2,
  );
  expect(groups.map((g) => g.columns)).toEqual([2, 1]);
  expect(groups[0].hidden.map((e) => e.id)).toEqual(["10.5"]);
  expect(groups[0].items.map((e) => e.column)).toEqual([0, 1, 0]);
});
test("month reserves a slot only when needed and includes clipped bars", () => {
  expect(monthSlots(2, 1, 3)).toEqual({ visible: 2, more: 0 });
  expect(monthSlots(3, 1, 3)).toEqual({ visible: 1, more: 2 });
  expect(monthSlots(2, 1, 2, 2)).toEqual({ visible: 0, more: 4 });
  expect(
    allDayLayout([{ ...item(-24, 48), allDay: true }], [day])[0].span,
  ).toBe(1);
});
test("weekly days use a single count and following deletion truncates it", () => {
  const event = {
    ...item(9, 10),
    repeat: {
      type: "weekly" as const,
      interval: 2,
      mode: "count" as const,
      value: 5,
      weekdays: [3, 5],
    },
  };
  const occurrences = eventsToDisplay([event], day, hour(24 * 32));
  expect(occurrences.map((e) => +e.displayStart)).toEqual(
    [0, 2, 4, 14, 16].map((d) => +hour(24 * d + 9)),
  );
  expect(getRepeatDefinitionBefore(event, hour(9))).toBeNull();
  expect(getRepeatDefinitionBefore(event, hour(24 * 14 + 9))?.value).toBe(3);
  expect(
    eventsToDisplay(
      [{ ...event, excludedDates: [hour(9)] }],
      day,
      hour(24 * 32),
    ),
  ).toHaveLength(4);
});
test("shortcuts ignore editors, composition, modifiers and handled events", () => {
  const event = { target: { closest: () => null } } as unknown as KeyboardEvent;
  expect(shortcutAllowed(event)).toBe(true);
  for (const extra of [
    { target: { closest: () => true } },
    { ctrlKey: true },
    { isComposing: true },
    { defaultPrevented: true },
  ]) {
    expect(shortcutAllowed({ ...event, ...extra } as KeyboardEvent)).toBe(
      false,
    );
  }
});
test("search checks title and location, and generated events are read-only", () => {
  const e = item(8, 9);
  expect(matchesEvent(e, " DESIGN ")).toBe(true);
  expect(matchesEvent(e, "brar")).toBe(true);
  expect(matchesEvent(e, "missing")).toBe(false);
  expect(canEdit({ ...e, courseId: "CS" })).toBe(false);
  expect(canEdit({ ...e, readonly: true })).toBe(false);
});
