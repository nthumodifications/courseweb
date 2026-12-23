import terms from "./talks.patterns.json";
import { parse } from "node-html-parser";
import type { AnnouncementsResponse } from "./announcements";

const patterns = {
  keyword: new RegExp(terms.keyword, "iu"),
  exclude: new RegExp(terms.exclude, "iu"),
  numericDate: new RegExp(terms.numericDate, "iu"),
  clock: new RegExp(terms.clock, "iu"),
  afternoon: new RegExp(terms.afternoon, "iu"),
  morning: new RegExp(terms.morning, "iu"),
  dateLabel: new RegExp(terms.dateLabel, "iu"),
  rangeSeparator: new RegExp(terms.rangeSeparator, "iu"),
  speakerWithTitle: new RegExp(terms.speakerWithTitle, "iu"),
};

export const isTalk = (title: string) =>
  patterns.keyword.test(title) && !patterns.exclude.test(title);

export const validDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);
const pad = (n: number) => String(n).padStart(2, "0");
const DAY_MS = 24 * 60 * 60 * 1000;
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function eventDate(text: string, posted: string) {
  const numeric = patterns.numericDate.exec(text);
  const english =
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b(?:,?\s+(20\d\d))?/i.exec(
      text,
    );
  if (!numeric && !english) return;
  const year = Number(numeric ? numeric[1] : english?.[3]);
  const month = numeric
    ? Number(numeric[2])
    : months.indexOf(english![1].toLowerCase()) + 1;
  const day = Number(numeric ? numeric[3] : english?.[2]);
  if (year) {
    const value = [year < 1000 ? year + 1911 : year, pad(month), pad(day)].join(
      "-",
    );
    return validDate(value) ? value : undefined;
  }
  const candidates = (base: number) =>
    [base - 1, base, base + 1]
      .map((y) => [y, pad(month), pad(day)].join("-"))
      .filter(validDate);
  if (validDate(posted)) {
    // Talks are announced shortly before they happen: take the year closest
    // to the posting date.
    return candidates(Number(posted.slice(0, 4))).sort(
      (a, b) =>
        Math.abs(Date.parse(a) - Date.parse(posted)) -
        Math.abs(Date.parse(b) - Date.parse(posted)),
    )[0];
  }
  // Many upstream articles have no posting date. Use today instead, allowing
  // up to ~2 months ahead; anything later is an old talk from the past year
  // (an undated "05月28日" seen in December is last May, not next May).
  const now = Date.now();
  const ahead = now + 62 * DAY_MS;
  return candidates(new Date(now).getUTCFullYear())
    .filter((value) => Date.parse(value) <= ahead)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}
const clock = patterns.clock;
function time(m: RegExpExecArray, inherit = false) {
  let h = Number(m[2]);
  const period = m[1] || m[5];
  if (h < 12 && (period ? patterns.afternoon.test(period) : inherit)) h += 12;
  if (h === 12 && patterns.morning.test(period)) h = 0;
  return (
    pad(h) +
    ":" +
    pad(Number(m[3] || m[4] || (m[0].includes(terms.halfHour) ? 30 : 0)))
  );
}
export function parseTalk(raw: string, posted: string) {
  const text = raw.normalize("NFKC").replace(/[ \t]+/g, " ");
  const when = text.match(patterns.dateLabel)?.[1];
  const date = (when && eventDate(when, posted)) || eventDate(text, posted);
  const source = when && clock.test(when) ? when : text;
  const first = clock.exec(source);

  const rest =
    first &&
    source
      .slice(first.index + first[0].length)
      .match(patterns.rangeSeparator)?.[1];
  const last = rest && clock.exec(rest);
  const start =
    first &&
    time(
      first,
      Boolean(
        last && /pm/i.test(last[5]) && Number(first[2]) < Number(last[2]),
      ),
    );
  const end =
    last && last.index === 0 && time(last, Number(start?.slice(0, 2)) >= 12);
  const field = (label: string) =>
    text
      .match(
        new RegExp(
          "(?:" +
            label +
            ")\\s*[: ]\\s*([^\\n|,;\\u3010\\u3011\\]]{1,90}?)" +
            "(?=\\s*(?:" +
            terms.labels +
            ")\\s*:|[\\n|,;\\u3010\\u3011\\]]|$)",
          "i",
        ),
      )?.[1]
      .trim();
  const location =
    field(terms.venue) ??
    text.match(/(?:Room|Rm\.?)\s+[A-Z]?\d+[A-Z]?/i)?.[0] ??
    text.match(/@\s*([^,;|\n]+)/)?.[1];
  const speaker =
    field(terms.speaker) ??
    text.match(
      /\b(?:Prof(?:essor)?|Dr)\.?\s+[A-Z][a-zA-Z-]+(?:\s+[A-Z][a-zA-Z-]+){1,2}/,
    )?.[0] ??
    text.match(patterns.speakerWithTitle)?.[1];
  return {
    ...(date && { date }),
    ...(start && { start }),
    ...(end && start && end > start && { end }),
    ...(location && { location }),
    ...(speaker && { speaker }),
  };
}
type Detail = ReturnType<typeof parseTalk>;
async function page(
  link: string,
  posted: string,
  fetcher: typeof fetch,
  cache?: Cache,
): Promise<Detail> {
  const key = new Request(
    "https://api.nthumods.com/internal/talk?link=" + encodeURIComponent(link),
  );
  let result: Detail = {};
  let ttl = 300;
  try {
    const cached = await cache?.match(key).catch(() => undefined);
    if (cached) return (await cached.json()) as Detail;
    const response = await fetcher(link, {
      // Workers reject redirect: "error"; a manual 3xx fails the ok check.
      redirect: "manual",
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok || !response.body)
      throw new Error("Unavailable talk page");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    while (html.length < 200000) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
    }
    void reader.cancel().catch(() => {});
    const root = parse(html.slice(0, 200000));
    root
      .querySelectorAll("script,style,nav,footer")
      .forEach((node) => node.remove());
    result = parseTalk(
      (root.querySelector(".mpgdetail,article,main") ?? root).structuredText,
      posted,
    );
    ttl = 21600;
  } catch {
    /* Keep title details when a department site is down. */
  }
  await cache
    ?.put(
      key,
      Response.json(result, {
        headers: { "Cache-Control": "public, max-age=" + ttl },
      }),
    )
    .catch(() => {});
  return result;
}
function candidates(data: AnnouncementsResponse, department: string) {
  const sources = data.sources.filter((s) => s.department === department);
  const ids = new Set(sources.map((s) => s.id));
  const hosts = new Set(sources.map((s) => new URL(s.link).host));
  const items = data.articles
    .filter((a) => isTalk(a.title) && a.sourceIds.some((id) => ids.has(id)))
    .map(({ title, link, date: posted }) => ({
      title,
      link,
      posted,
      department,
      ...parseTalk(title, posted),
    }));
  return { items, hosts };
}

export async function departmentTalks(
  data: AnnouncementsResponse,
  departments: string[],
  from: string,
  to: string,
  fetcher: typeof fetch,
  cache?: Cache,
) {
  const inRange = (date?: string) =>
    date ? (!from || date >= from) && (!to || date <= to) : !from && !to;
  const seen = new Set<string>();
  const groups = departments.map((department) => {
    const { items, hosts } = candidates(data, department);
    const unique = items.filter((item) => {
      if (seen.has(item.link)) return false;
      seen.add(item.link);
      return true;
    });
    const queue = unique.filter(
      (t) =>
        (!t.date || inRange(t.date)) &&
        (!t.date || !t.start || !t.end || !t.speaker || !t.location) &&
        hosts.has(new URL(t.link).host),
    );
    return { unique, queue };
  });
  const items = groups.flatMap((group) => group.unique);
  // Share the request budget round-robin so a busy department cannot monopolize it.
  const pending: typeof items = [];
  for (let i = 0; i < 12 && pending.length < 12; i++) {
    for (const { queue } of groups) {
      if (queue[i]) pending.push(queue[i]);
      if (pending.length === 12) break;
    }
  }
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (pending.length) {
        const item = pending.shift()!;
        const details = await page(item.link, item.posted, fetcher, cache);
        Object.assign(item, { ...details, ...item });
        if (item.end && item.start && item.end <= item.start) delete item.end;
      }
    }),
  );
  return items
    .filter((t) => inRange(t.date))
    .sort((a, b) =>
      ((a.date ?? "z") + (a.start ?? "")).localeCompare(
        (b.date ?? "z") + (b.start ?? ""),
      ),
    );
}
