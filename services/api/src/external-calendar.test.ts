import { test, expect } from "bun:test";
import { calendarUrl, parseCalendar, readCalendar } from "./external-calendar";

test("accepts secure feeds and rejects local, numeric, credentialed and nonstandard targets", () => {
  expect(calendarUrl("webcal://feeds.example.org/a?key=x").href).toBe(
    "https://feeds.example.org/a?key=x",
  );
  for (const host of [
    "localhost",
    "foo.localhost.",
    "intranet",
    "169.254.169.254",
    "10.0.0.1",
    "[::1]",
    "[::ffff:127.0.0.1]",
    "2130706433",
    "0x7f000001",
    "example.org:444",
    "name@feed.example",
    "private.local",
    "8.8.8.8",
  ])
    expect(() => calendarUrl("https://" + host)).toThrow();
  expect(() => calendarUrl("http://example.org")).toThrow();
});

test("cuts off chunked bodies and rejects non-calendars", async () => {
  const stream = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(1048576));
    },
  });
  await expect(readCalendar(new Response(stream))).rejects.toThrow();
  await expect(readCalendar(new Response("<html/>"))).rejects.toThrow();
});

test("expands Taipei recurrences with exceptions and returns UTC and exclusive date boundaries", () => {
  const feed = parseCalendar(
    `BEGIN:VCALENDAR
VERSION:2.0
X-WR-CALNAME:Team
BEGIN:VEVENT
UID:lab
DTSTART;TZID=Asia/Taipei:20261201T100000
DTEND;TZID=Asia/Taipei:20261201T110000
RRULE:FREQ=WEEKLY;COUNT=5
EXDATE;TZID=Asia/Taipei:20261208T100000
SUMMARY:Meeting
END:VEVENT
BEGIN:VEVENT
UID:holiday
DTSTART;VALUE=DATE:20261212
END:VEVENT
BEGIN:VEVENT
UID:call
DTSTART:20261202T180000Z
DTEND:20261202T190000Z
END:VEVENT
END:VCALENDAR`,
    Date.parse("2026-12-01"),
    Date.parse("2026-12-20"),
  );
  expect(feed.name).toBe("Team");
  expect(feed.events.map((e) => e.start)).toEqual([
    "2026-12-01T02:00:00.000Z",
    "2026-12-15T02:00:00.000Z",
    "2026-12-11T16:00:00.000Z",
    "2026-12-02T18:00:00.000Z",
  ]);
  expect(feed.events[2]).toMatchObject({
    allDay: true,
    end: "2026-12-12T16:00:00.000Z",
  });
});
