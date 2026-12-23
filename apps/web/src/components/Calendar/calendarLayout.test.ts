import { expect, test } from "bun:test";
import {
  matchesEvent,
  monthBarLimit,
  monthCapacity,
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
const slots = (...events: DisplayCalendarEvent[]) =>
  timedGroups(events, 3)[0].items;

test("equal and nearby starts share columns, longest first on ties", () => {
  const long = item(9, 12);
  const items = slots(item(9, 10), long, item(9.5, 11));
  expect(items[0].event).toBe(long);
  expect(items.map((i) => i.left)).toEqual([0, 1 / 3, 2 / 3]);
  expect(items.every((i) => i.width === 1 / 3)).toBe(true);
});
test("later starts stack to the right edge, one step per live level", () => {
  const [{ items }] = timedGroups([item(9, 13), item(10, 12), item(11, 12)], 2);
  expect(items.map((i) => i.left)).toEqual([0, 0.22, 0.44]);
  for (const i of items) expect(i.left + i.width).toBeCloseTo(1);
});
test("chain drops the expired ancestor and adjacent events reset", () => {
  const groups = timedGroups(
    [item(13, 14), item(9, 11), item(10, 12), item(11, 13)],
    2,
  );
  expect(groups.map((g) => g.items.map((i) => i.left))).toEqual([
    [0, 0.22, 0.22],
    [0],
  ]);
});
test("reuse expands across columns free for the entire interval", () => {
  const items = slots(item(9, 12), item(9, 9.5), item(9, 9.25), item(9.5, 11));
  expect(items.at(-1)).toMatchObject({ left: 1 / 3, width: 2 / 3 });
});
test("dense overlaps keep overflow in start order", () => {
  const group = timedGroups(
    Array.from({ length: 5 }, (_, i) => item(9, 10 + i)),
    3,
  )[0];
  expect(group.items).toHaveLength(3);
  expect(group.hidden.map((e) => e.end)).toEqual([hour(11), hour(10)]);
});
test("midnight slices are laid out independently", () => {
  const events = [item(21, 24), item(23, 26)];
  const slice = (n: number) =>
    slots(...eventsToDisplay(events, hour(n), hour(n + 24)));
  expect(slice(0)[1]).toMatchObject({
    left: 0.22,
    event: { displayEnd: hour(24) },
  });
  expect(slice(24)[0]).toMatchObject({
    left: 0,
    width: 1,
    event: { displayStart: hour(24) },
  });
});
test("month reserves a slot only when needed and includes clipped bars", () => {
  expect(monthSlots(2, 1, 3)).toEqual({ visible: 2, more: 0 });
  expect(monthSlots(3, 1, 3)).toEqual({ visible: 1, more: 2 });
  expect(monthSlots(2, 1, 2, 2)).toEqual({ visible: 0, more: 4 });
  expect(
    allDayLayout([{ ...item(-24, 48), allDay: true }], [day])[0].span,
  ).toBe(1);
});
test("month rows show as many events as their height allows", () => {
  expect([40, 114, 130, 220].map(monthCapacity)).toEqual([2, 3, 4, 8]);
  const fits = [
    { lanes: 4, timed: 0 },
    { lanes: 1, timed: 3 },
  ];
  expect(monthBarLimit(fits, 4)).toBe(4);
  expect(monthBarLimit([...fits, { lanes: 1, timed: 4 }], 4)).toBe(3);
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
