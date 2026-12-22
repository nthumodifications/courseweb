import { expect, test } from "bun:test";
import {
  editSubscription,
  normalizeSubscriptions,
  importedEvents,
  errorKey,
  visibleFeed,
  freshness,
  refreshInterval,
} from "./externalCalendars";
import { timetableColors } from "@courseweb/shared";

test("normalizes webcal, ignores unsafe or duplicate subscriptions and preserves visibility", () => {
  const item = {
    id: "one",
    name: " Lab ",
    url: "webcal://example.org/a",
    color: timetableColors.ashes[0],
    hidden: true,
  };
  expect(
    normalizeSubscriptions([
      null,
      {},
      item,
      { ...item, id: "two", url: "https://example.org/a" },
      { ...item, id: "bad", url: "https://127.1/a" },
      { ...item, id: "css", url: "https://example.org/b", color: "url(x)" },
    ]),
  ).toEqual([
    {
      ...item,
      today: true,
      revision: undefined,
      name: "Lab",
      url: "https://example.org/a",
    },
  ]);
  expect(normalizeSubscriptions({})).toEqual([]);
});

test("edits retain identity and refresh the query only on a changed link", () => {
  const [item] = normalizeSubscriptions([
    {
      id: "a",
      url: "https://example.org",
      name: "A",
      color: timetableColors.ashes[0],
    },
  ]);
  expect(visibleFeed(item, true)).toBe(true);
  const edited = editSubscription(item, {
    name: "B",
    today: false,
    color: timetableColors.ashes[1],
  });
  expect(edited).toMatchObject({
    id: "a",
    name: "B",
    color: timetableColors.ashes[1],
  });
  expect(edited.revision).toBeUndefined();
  expect(visibleFeed(edited, true)).toBe(false);
  expect(visibleFeed(edited, false)).toBe(true);
  expect(visibleFeed({ ...edited, hidden: true }, false)).toBe(false);
  expect(
    editSubscription(edited, { url: "https://example.org/new" }).revision,
  ).toBeTruthy();
});
test("stale snapshots distinguish failed refresh from first load", () => {
  expect(freshness(0, true, 60000)).toBeUndefined();
  expect(freshness(1, false, 60001)).toEqual({ minutes: 1, stale: false });
  expect(freshness(1, true, 60001)?.stale).toBe(true);
  expect(freshness(1, false, refreshInterval + 2)?.stale).toBe(true);
});
test("only recognized machine reasons select localized messages", () => {
  for (const code of ["not_found", "forbidden"])
    expect(errorKey(Error(code))).toBe("expired");
  for (const code of ["too_large", "timeout", "not_calendar"])
    expect(errorKey(Error(code))).toBe(code);
  expect(errorKey(Error("invalid_url"))).toBe("invalid");
  expect(errorKey(Error("network"))).toBe("unavailable");
});

test("one-off imports are editable, tagged and keep native recurrence", () => {
  const repeat = {
    type: "weekly",
    interval: 1,
    value: 3,
    mode: "count",
  } as const;
  const [event] = importedEvents(
    {
      name: "",
      events: [
        {
          uid: "1",
          start: "2026-12-21T16:00:00Z",
          end: "2026-12-23T16:00:00Z",
          title: "Lab",
          allDay: true,
          description: "Agenda",
          repeat,
        },
      ],
    },
    "team.ics",
    timetableColors.ashes[0],
  );
  expect(event).toMatchObject({
    tag: "team.ics",
    details: "Agenda",
    repeat,
    allDay: true,
  });
  expect(event.end.toISOString()).toBe("2026-12-23T15:59:59.999Z");
  expect(event.readonly).toBeUndefined();
});
