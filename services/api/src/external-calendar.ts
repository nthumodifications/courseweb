import { parse as parseHtml } from "node-html-parser";
import { Hono } from "hono";
import ipaddr from "ipaddr.js";
import ICAL from "ical.js";
import { fromZonedTime } from "date-fns-tz";
import { rateLimitMiddleware } from "./utils/rate-limit";
import { getDefaultCache } from "./utils/cached-upstream";
import type { Bindings } from "./index";

const DAY = 86400000;
const MAX_BYTES = 2 * 1024 * 1024;

export function calendarUrl(input: string) {
  const url = new URL(input.trim().replace(/^webcal:\/\//i, "https://"));
  const host = url.hostname.replace(/\.$/, "");
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host) ||
    ipaddr.isValid(host) ||
    /\.(localhost|local|internal|lan|home|onion)$/.test(host)
  )
    throw Error();
  url.hash = "";
  return url;
}

// Check both address families on every hop. Worker fetch also uses public
// egress, so a DNS change after this check cannot grant local network access.
async function checkHost(host: string, signal: AbortSignal) {
  const addresses = await Promise.all(
    ["A", "AAAA"].map(async (type) => {
      const response = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${host}&type=${type}`,
        {
          headers: { accept: "application/dns-json" },
          signal,
          // Workers reject redirect: "error"; a manual 3xx fails the ok check.
          redirect: "manual",
        },
      );
      if (!response.ok) throw Error();
      const dns = (await response.json()) as {
        Status: number;
        Answer?: { type: number; data: string }[];
      };
      if (dns.Status !== 0) throw Error();
      return (dns.Answer ?? []).filter((a) => a.type === 1 || a.type === 28);
    }),
  );
  const records = addresses.flat();
  if (
    !records.length ||
    records.some((a) => ipaddr.parse(a.data).range() !== "unicast")
  )
    throw Error();
}

class FeedError extends Error {}
export function failureReason(error: unknown) {
  if (error instanceof FeedError) return error.message;
  if (
    error instanceof Error &&
    ["TimeoutError", "AbortError"].includes(error.name)
  )
    return "timeout";
  return "unavailable";
}

export async function readCalendar(response: Response) {
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > MAX_BYTES
  ) {
    await response.body?.cancel();
    if ([404, 410].includes(response.status)) throw new FeedError("not_found");
    if ([401, 403].includes(response.status)) throw new FeedError("forbidden");
    if (!response.ok) throw new FeedError("unavailable");
    throw new FeedError(
      Number(response.headers.get("content-length")) > MAX_BYTES
        ? "too_large"
        : "not_calendar",
    );
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0,
    text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new FeedError("too_large");
    }
    text += decoder.decode(value, { stream: true });
  }
  text = (text + decoder.decode()).trim();
  if (!/^BEGIN:VCALENDAR\r?\n/i.test(text) || !/\nEND:VCALENDAR$/i.test(text))
    throw new FeedError("not_calendar");
  return text;
}

async function download(url: URL) {
  const signal = AbortSignal.timeout(10000);
  for (let hop = 0; hop <= 3; hop++) {
    await checkHost(url.hostname, signal);
    // Fetching the user's calendar link is the feature. Every hop is
    // validated first: calendarUrl() (https, public hostname, no port or
    // credentials) and checkHost() (DNS resolves only to public unicast).
    const init: RequestInit = {
      redirect: "manual",
      signal,
      headers: { Accept: "text/calendar" },
    };
    const response = await fetch(url.href, init); // NOSONAR
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location)
      return readCalendar(response);
    await response.body?.cancel();
    url = calendarUrl(new URL(location, url).href);
  }
  throw Error();
}

function instant(time: ICAL.Time, zone: string) {
  if (!time.isDate && time.zone !== ICAL.Timezone.localTimezone)
    return time.toJSDate();
  return fromZonedTime(time.toString(), time.isDate ? "Asia/Taipei" : zone);
}

function plainText(value?: string) {
  if (!value) return;
  const source = value.slice(0, 16000);
  if (!/<[a-z!/]/i.test(source)) return source.trim().slice(0, 2000);
  const html = parseHtml(source.replace(/<\/?(?:br|p|div)\b[^<>]*>/gi, "\n"));
  html.querySelectorAll("script,style").forEach((node) => node.remove());
  return html.text.trim().slice(0, 2000);
}

// Only keep rules whose wall-clock and month-end semantics match the user store.
function storedRule(event: ICAL.Event, zone: string) {
  const c = event.component;
  const rules = c.getAllProperties("rrule");
  if (rules.length !== 1 || ["exdate", "rdate"].some((k) => c.hasProperty(k)))
    return;
  const rule = rules[0].getFirstValue() as ICAL.Recur;
  const parts = Object.keys(rule.parts);
  const weekday = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][
    event.startDate.dayOfWeek() - 1
  ];
  const sameWeekday =
    rule.freq === "WEEKLY" &&
    parts.length === 1 &&
    rule.parts.BYDAY?.join() === weekday;
  if (
    (parts.length && !sameWeekday) ||
    !(rule.count || rule.until) ||
    !["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(rule.freq)
  )
    return;
  if (
    rule.interval < 1 ||
    rule.interval > 1000 ||
    (rule.count && rule.count * rule.interval > 10000)
  )
    return;
  const start = event.startDate;
  if (!start.isDate && !["Asia/Taipei", "UTC"].includes(zone)) return;
  if (
    ["MONTHLY", "YEARLY"].includes(rule.freq) &&
    (start.day > 28 || start.zone === ICAL.Timezone.utcTimezone)
  )
    return;
  const value = rule.count || instant(rule.until!, zone).getTime();
  if (!Number.isFinite(value) || (rule.count && rule.count > 5000)) return;
  return {
    type: rule.freq.toLowerCase(),
    interval: rule.interval || 1,
    mode: rule.count ? "count" : "date",
    value,
  };
}

export function parseCalendar(
  text: string,
  from: number,
  to: number,
  importing = false,
) {
  let expanded = false;
  const root = new ICAL.Component(ICAL.parse(text));
  const name = String(root.getFirstPropertyValue("x-wr-calname") || "").slice(
    0,
    120,
  );
  const events = [];
  let budget = 30000;
  const components = root.getAllSubcomponents("vevent");
  const exceptions = new Map<string, ICAL.Component[]>();
  for (const item of components) {
    if (!item.hasProperty("recurrence-id")) continue;
    const uid = String(item.getFirstPropertyValue("uid"));
    if (!exceptions.has(uid)) exceptions.set(uid, []);
    exceptions.get(uid)!.push(item);
  }
  for (const component of components) {
    if (
      component.hasProperty("recurrence-id") ||
      !component.hasProperty("dtstart")
    )
      continue;
    const uid: string = String(
      component.getFirstPropertyValue("uid") || events.length,
    );
    const event = new ICAL.Event(component, {
      exceptions: exceptions.get(uid) ?? [],
    });
    if (
      event.isRecurring() &&
      component
        .getAllProperties("rrule")
        .some((rule) =>
          /FREQ=(SECONDLY|MINUTELY)|INTERVAL=0(?:;|$)/i.test(
            rule.toICALString(),
          ),
        )
    )
      throw Error();
    const zone = String(
      component.getFirstProperty("dtstart")?.getParameter("tzid") ||
        root.getFirstPropertyValue("x-wr-timezone") ||
        "Asia/Taipei",
    );
    const repeat =
      importing && !exceptions.has(uid) ? storedRule(event, zone) : undefined;
    const bounded = !importing || (event.isRecurring() && !repeat);
    if (importing && bounded) expanded = true;
    if (
      repeat &&
      event.isRecurring() &&
      component.getFirstPropertyValue("status") === "CANCELLED"
    )
      continue;
    const iterator = event.iterator();
    const description = plainText(event.description);
    while (true) {
      if (--budget < 0) throw new FeedError("too_large");
      const slot = iterator.next();
      if (!slot || (bounded && instant(slot, zone).getTime() >= to)) break;
      const { startDate, endDate, item } = event.getOccurrenceDetails(slot);
      if (item.component.getFirstPropertyValue("status") === "CANCELLED")
        continue;
      const start = instant(startDate, zone),
        end = instant(endDate, zone);
      if (!Number.isFinite(+start + +end)) throw Error();
      if (+end <= +start)
        end.setTime(+start + (startDate.isDate ? DAY : 60000));
      if (bounded && (+end <= from || +start >= to)) continue;
      const url = String(item.component.getFirstPropertyValue("url") || "");
      events.push({
        uid,
        repeat,
        description: item === event ? description : plainText(item.description),
        title: (item.summary || "").slice(0, 512),
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: startDate.isDate,
        location: item.location?.slice(0, 512),
        url: /^https?:\/\//i.test(url) ? url : undefined,
      });
      if (events.length > 5000) throw new FeedError("too_large");
      if (repeat) break;
    }
  }
  return { name, events, expanded };
}

function checkedParse(...args: Parameters<typeof parseCalendar>) {
  try {
    return parseCalendar(...args);
  } catch (error) {
    throw error instanceof FeedError ? error : new FeedError("not_calendar");
  }
}

export default new Hono<{ Bindings: Bindings }>()
  .use(
    "/external",
    rateLimitMiddleware({
      limiter: "EXTERNAL_CALENDAR_RATE_LIMITER",
      whenUnavailable: "block",
      errorMessage: "unavailable",
      unavailableMessage: "unavailable",
    }),
  )
  .post("/external", async (c) => {
    c.header("Cache-Control", "private, no-store");
    try {
      const text = await readCalendar(
        new Response(c.req.raw.body, {
          headers: { "content-length": c.req.header("content-length") ?? "0" },
        }),
      );
      const now = Date.now();
      return c.json(checkedParse(text, now - 365 * DAY, now + 365 * DAY, true));
    } catch (error) {
      return c.json({ error: failureReason(error) }, 400);
    }
  })
  .get("/external", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const q = c.req.query();
    const from = q.from ? Date.parse(q.from) : Date.now();
    const to = q.to ? Date.parse(q.to) : from + 90 * DAY;
    let url;
    try {
      url = calendarUrl(q.url);
      if (!(to > from && to - from <= 400 * DAY)) throw Error();
    } catch {
      return c.json({ error: "invalid_url" }, 400);
    }
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(url.href),
    );
    const hash = Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    try {
      const cache = getDefaultCache();
      // Cache key on our own origin, derived from a SHA-256 hash: no request
      // is sent to this URL.
      const key = new Request(new URL("/_feeds/" + hash, c.req.url).href); // NOSONAR
      const hit =
        q.fresh === "1"
          ? undefined
          : await cache?.match(key).catch(() => undefined);
      const text = hit ? await hit.text() : await download(url);
      const data = checkedParse(text, from, to);
      if (cache && !hit)
        c.executionCtx.waitUntil(
          cache
            .put(
              key,
              new Response(text, {
                headers: { "Cache-Control": "max-age=900" },
              }),
            )
            .catch(() => {}),
        );
      return c.json(data);
    } catch (error) {
      console.warn("Calendar unavailable", hash);
      return c.json({ error: failureReason(error) }, 502);
    }
  });
