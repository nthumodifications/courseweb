import { test, expect } from "bun:test";
import app, {
  failureReason,
  calendarUrl,
  parseCalendar,
  readCalendar,
} from "./external-calendar";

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

const fixture = (fields: string) => `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:test
SUMMARY:Example
${fields}
END:VEVENT
END:VCALENDAR`;

test("description is plain, bounded text and unsafe links are omitted", () => {
  const event = parseCalendar(
    fixture(`DTSTART:20261222T000000Z
DESCRIPTION:<p>Hello</p><script>bad()</script><b>${"A".repeat(2100)}</b>
URL:javascript:alert(1)`),
    0,
    Infinity,
  ).events[0];
  expect(event.description).toHaveLength(2000);
  expect(event.description?.startsWith("Hello\nAAAA")).toBe(true);
  expect(event.url).toBeUndefined();
});

test("maps upstream failures, size and timeouts without disclosing the URL", async () => {
  for (const [status, reason] of [
    [401, "forbidden"],
    [403, "forbidden"],
    [404, "not_found"],
    [410, "not_found"],
    [500, "unavailable"],
    [200, "not_calendar"],
  ] as const) {
    await expect(readCalendar(new Response("bad", { status }))).rejects.toThrow(
      reason,
    );
  }
  await expect(
    readCalendar(
      new Response("bad", { headers: { "content-length": "2097153" } }),
    ),
  ).rejects.toThrow("too_large");
  expect(failureReason(new DOMException("slow", "TimeoutError"))).toBe(
    "timeout",
  );
  expect(await (await app.request("/external?url=file:test")).json()).toEqual({
    error: "invalid_url",
  });
});

test("file import retains native recurrence, TZID and exclusive all-day bounds", async () => {
  const body = fixture(
    "DTSTART;TZID=Asia/Taipei:20261222T100000\nRRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=4",
  );
  const response = await app.request("/external", { method: "POST", body });
  expect(await response.json()).toMatchObject({
    events: [
      {
        start: "2026-12-22T02:00:00.000Z",
        repeat: { type: "weekly", mode: "count", value: 4, interval: 1 },
      },
    ],
  });
  const file = (fields: string) =>
    parseCalendar(
      fixture(fields),
      Date.parse("2026-12-20"),
      Date.parse("2026-12-31"),
      true,
    );
  expect(
    file("DTSTART;VALUE=DATE:20200101\nDTEND;VALUE=DATE:20200103").events[0],
  ).toMatchObject({ allDay: true, end: "2020-01-02T16:00:00.000Z" });
  const complex = file(
    "DTSTART:20261222T010000Z\nRRULE:FREQ=WEEKLY;BYDAY=TU,WE",
  );
  expect(complex.expanded).toBe(true);
  expect(complex.events).toHaveLength(4);
});

test("fresh skips cache lookup, replaces content and still passes the limiter", async () => {
  const old = globalThis.fetch;
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "caches");
  let hits = 0,
    writes = 0,
    checks = 0;
  const body = fixture("DTSTART:20261222T000000Z");
  try {
    Object.defineProperty(globalThis, "caches", {
      configurable: true,
      value: {
        default: {
          match: async () => {
            hits++;
            return new Response(body);
          },
          put: async () => {
            writes++;
          },
        },
      },
    });
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      // Cloudflare Workers throw on redirect: "error", unlike Bun.
      if (init?.redirect === "error") throw new TypeError("Invalid redirect");
      return String(input).includes("dns-query")
        ? Response.json({ Status: 0, Answer: [{ type: 1, data: "8.8.8.8" }] })
        : new Response(body);
    }) as typeof fetch;
    const request = (suffix: string) =>
      app.request(
        "/external?url=https://example.org/test" + suffix,
        {},
        {
          EXTERNAL_CALENDAR_RATE_LIMITER: {
            limit: async () => ({ success: ++checks <= 2 }),
          },
        },
        { waitUntil: () => {} } as ExecutionContext,
      );
    expect((await request("")).status).toBe(200);
    expect((await request("&fresh=1")).status).toBe(200);
    expect((await request("&fresh=1")).status).toBe(429);
    expect([hits, writes, checks]).toEqual([1, 1, 3]);
  } finally {
    globalThis.fetch = old;
    if (descriptor) Object.defineProperty(globalThis, "caches", descriptor);
    else Reflect.deleteProperty(globalThis, "caches");
  }
});

test("file endpoint rejects oversized or invalid content and fails closed on limiter errors", async () => {
  const post = (body: string) =>
    app.request("/external", { method: "POST", body });
  expect(await (await post("invalid")).json()).toEqual({
    error: "not_calendar",
  });
  expect(await (await post("x".repeat(2 * 1024 * 1024 + 1))).json()).toEqual({
    error: "too_large",
  });
  const limited = await app.request(
    "/external?fresh=1",
    {},
    {
      EXTERNAL_CALENDAR_RATE_LIMITER: {
        limit: async () => {
          throw Error("offline");
        },
      },
    },
  );
  expect(limited.status).toBe(503);
  expect(await limited.json()).toEqual({ error: "unavailable" });
});
