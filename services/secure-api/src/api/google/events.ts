import { randomInt } from "node:crypto";
import { z } from "zod";
import { Failure, type Http } from "./oauth";
export const calendarId = z
  .string()
  .min(1)
  .max(512)
  // Holiday and birthday calendars have "#" in their ids.
  .regex(/^[^\s/?\\\x00-\x1f\x7f-\uffff]+$/)
  .refine((s) => s !== "." && s !== "..");
const eventId = z.string().regex(/^[a-zA-Z0-9_-]{1,1024}$/);
const instant = z.string().datetime({ offset: true });
export const windowSchema = z
  .object({
    ids: z.array(calendarId).min(1).max(250),
    from: instant,
    to: instant,
  })
  .refine(({ from, to }) => {
    const span = Date.parse(to) - Date.parse(from);
    return span > 0 && span <= 400 * 86400000;
  });
const fields = z
  .object({
    summary: z.string().max(1024),
    location: z.string().max(8192),
    // Omitted when unchanged, so Google's HTML formatting survives an edit.
    description: z.string().max(65536).optional(),
    start: instant,
    end: instant,
    allDay: z.boolean(),
    rule: z
      .string()
      .regex(
        /^RRULE:FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY);INTERVAL=\d{1,4}(;BYDAY=(SU|MO|TU|WE|TH|FR|SA)(,(SU|MO|TU|WE|TH|FR|SA)){0,6})?;(COUNT=\d{1,5}|UNTIL=\d{8}(T\d{6}Z)?)$/,
      )
      .optional(),
  })
  .refine((v) => Date.parse(v.start) < Date.parse(v.end));
export const writeSchema = z.object({
  calendarId,
  id: eventId.optional(),
  etag: z
    .string()
    .regex(/^"[^"\r\n]{1,256}"$/)
    .optional(),
  scope: z.enum(["this", "following", "all"]).default("this"),
  notify: z.boolean().default(false),
  event: fields.optional(),
});
type Input = z.infer<typeof writeSchema>;
type When = { date?: string; dateTime?: string; timeZone?: string };
type Event = {
  id: string;
  etag: string;
  start: When;
  end: When;
  originalStartTime?: When;
  recurringEventId?: string;
  recurrence?: string[];
  attendees?: { self?: boolean }[];
  attendeesOmitted?: boolean;
  summary?: string;
  location?: string;
  description?: string;
  reminders?: unknown;
  colorId?: string;
  visibility?: string;
  transparency?: string;
  hangoutLink?: string;
  htmlLink?: string;
  status?: string;
};
type Calendar = {
  id: string;
  summary: string;
  backgroundColor: string;
  selected?: boolean;
  accessRole: string;
};
const zone = "Asia/Taipei";
const ms = (v: When) => Date.parse(v.dateTime ?? v.date + "T00:00:00+08:00");
const date = (n: number) => new Date(n + 28800000).toISOString().slice(0, 10);
const guests = (e: Event) =>
  e.attendees?.filter((a) => !a.self).length || Number(!!e.attendeesOmitted);
function present(e: Event) {
  const {
    id,
    etag,
    summary,
    location,
    description,
    start,
    end,
    recurringEventId,
    hangoutLink,
    htmlLink,
  } = e;
  return {
    id,
    etag,
    summary,
    location,
    description,
    start,
    end,
    recurringEventId,
    hangoutLink,
    htmlLink,
    guests: guests(e),
  };
}
export function times(v: z.infer<typeof fields>, offset = 0, timeZone = zone) {
  const when = (value: string, end = false) => {
    const n = Date.parse(value) + offset;
    return v.allDay
      ? { date: date(n + (end ? 86400000 : 0)) }
      : { dateTime: new Date(n).toISOString(), timeZone };
  };
  return { start: when(v.start), end: when(v.end, true) };
}
export function truncate(rule: string, original: When) {
  const cutoff = ms(original) - (original.date ? 86400000 : 1000);
  const until = (
    original.date
      ? date(cutoff)
      : new Date(cutoff).toISOString().replace(/\.\d+Z/, "Z")
  ).replace(/[-:]/g, "");
  return rule.replace(/;(COUNT|UNTIL)=[^;]+/g, "") + ";UNTIL=" + until;
}
export function google(token: string, http: Http) {
  async function request<T>(
    path: string,
    params: Record<string, string> = {},
    method = "GET",
    body?: unknown,
    etag?: string,
  ): Promise<T> {
    for (let i = 0; ; i++) {
      const r = await http(
        "https://www.googleapis.com/calendar/v3/" +
          path +
          "?" +
          new URLSearchParams(params),
        {
          method,
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
            ...(etag ? { "If-Match": etag } : {}),
          },
          body: JSON.stringify(body),
        },
      );
      if (r.ok) return (r.status === 204 ? null : await r.json()) as T;
      const data = (await r.json().catch(() => null)) as {
        error?: { errors?: { reason: string }[] };
      } | null;
      const reason = data?.error?.errors?.[0]?.reason ?? "upstream";
      if (
        i < 2 &&
        (r.status === 429 ||
          (r.status === 403 &&
            /^(userRateLimitExceeded|rateLimitExceeded|quotaExceeded)$/.test(
              reason,
            )))
      ) {
        await new Promise((resolve) =>
          setTimeout(resolve, 250 * 2 ** i + randomInt(150)),
        );
        continue;
      }
      throw new Failure(r.status, reason);
    }
  }
  async function pages<T>(path: string, params: Record<string, string> = {}) {
    const items: T[] = [];
    for (let i = 0; i < 10; i++) {
      const page = await request<{ items?: T[]; nextPageToken?: string }>(
        path,
        params,
      );
      items.push(...(page.items ?? []));
      if (!page.nextPageToken) return items;
      params["pageToken"] = page.nextPageToken;
    }
    throw new Failure(422, "tooMany");
  }
  const list = "users/me/calendarList";
  const path = (id: string) =>
    "calendars/" + encodeURIComponent(id) + "/events";
  async function calendars() {
    return (
      await pages<Calendar>(list, {
        maxResults: "250",
        minAccessRole: "reader",
      })
    ).map(({ id, summary, backgroundColor, accessRole, selected }) => ({
      selected,
      id,
      summary,
      backgroundColor,
      accessRole,
    }));
  }
  async function read({ ids, from, to }: z.infer<typeof windowSchema>) {
    const results: {
      id: string;
      events: ReturnType<typeof present>[];
      error?: string;
    }[] = [];
    const queue = [...new Set(ids)];
    async function worker() {
      while (queue.length) {
        const id = queue.shift()!;
        try {
          const items = await pages<Event>(path(id), {
            timeMin: from,
            timeMax: to,
            singleEvents: "true",
            maxResults: "2500",
            timeZone: zone,
          });
          results.push({
            id,
            events: items.filter((e) => e.status !== "cancelled").map(present),
          });
        } catch (e) {
          results.push({
            id,
            events: [],
            error: e instanceof Failure ? e.reason : "failed",
          });
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker));
    return results;
  }
  async function write(method: string, input: Input) {
    const { calendarId: cid, id, event: v, scope, notify, etag } = input;
    const create = method === "POST",
      remove = method === "DELETE";
    if ((!create && (!id || !etag)) || (create && id) || (!remove && !v))
      throw new Failure(400, "invalid");
    const role = await request<Calendar>(list + "/" + encodeURIComponent(cid));
    if (!["owner", "writer"].includes(role.accessRole))
      throw new Failure(403, "readonly");
    const base = path(cid),
      params = { sendUpdates: notify ? "all" : "none" };
    const content = v
      ? { summary: v.summary, description: v.description, location: v.location }
      : undefined;
    const insert = (body: unknown) =>
      request<Event>(base, params, "POST", body);
    if (create)
      return present(
        await insert({
          ...content,
          ...times(v!),
          recurrence: v!.rule ? [v!.rule] : undefined,
        }),
      );
    const route = (key: string) =>
      base + "/" + encodeURIComponent(eventId.parse(key));
    const instance = await request<Event>(route(id!));
    if (instance.etag !== etag)
      throw new Failure(409, "conflict", present(instance));
    const series =
      scope !== "this" && instance.recurringEventId
        ? await request<Event>(route(instance.recurringEventId))
        : undefined;
    const target = series ?? instance;
    if (!notify && (guests(instance) || guests(target)))
      throw new Failure(400, "attendees");
    const url = route(target.id);
    const original = instance.originalStartTime ?? instance.start;
    const offset = ms(target.start) - ms(original);
    const patch = (body: unknown, match: string) =>
      request<Event>(url, params, "PATCH", body, match);
    try {
      if (series && scope === "following" && offset !== 0) {
        const rules = series.recurrence ?? [];
        const rule = rules[0];
        if (rules.length !== 1 || !rule?.startsWith("RRULE:") || offset > 0)
          throw new Failure(422, "unsupported");
        let next = rule;
        const count = /;COUNT=(\d+)/.exec(rule);
        if (count && !remove) {
          const prior = await pages<Event>(url + "/instances", {
            timeMax: new Date(ms(original)).toISOString(),
            showDeleted: "true",
            maxResults: "2500",
          });
          const remaining =
            Number(count[1]) -
            prior.filter(
              (e) => ms(e.originalStartTime ?? e.start) < ms(original),
            ).length;
          if (remaining < 1) throw new Failure(422, "unsupported");
          next = rule.replace(count[0], ";COUNT=" + remaining);
        }
        const shortened = await patch(
          { recurrence: [truncate(rule, original)] },
          series.etag,
        );
        if (remove) return null;
        try {
          // The new series keeps settings our form does not show.
          const {
            attendees,
            reminders,
            colorId,
            visibility,
            transparency,
            description,
          } = series;
          return present(
            await insert({
              reminders,
              colorId,
              visibility,
              transparency,
              ...content,
              description: v!.description ?? description,
              ...times(v!, 0, series.start.timeZone),
              attendees,
              recurrence: [next],
            }),
          );
        } catch (error) {
          try {
            await patch({ recurrence: rules }, shortened.etag);
          } catch {
            throw new Failure(502, "restoreFailed");
          }
          throw error;
        }
      }
      if (remove) {
        await request(url, params, "DELETE", undefined, target.etag);
        return null;
      }
      return present(
        await patch(
          {
            ...content,
            ...times(v!, series ? offset : 0, target.start.timeZone),
            ...(!instance.recurringEventId && v!.rule
              ? { recurrence: [v!.rule] }
              : {}),
          },
          target.etag,
        ),
      );
    } catch (e) {
      if (e instanceof Failure && e.status === 412)
        throw new Failure(409, "conflict", present(await request<Event>(url)));
      throw e;
    }
  }
  return { calendars, read, write };
}
