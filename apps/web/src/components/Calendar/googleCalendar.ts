import {
  addTaipeiDays,
  endOfTaipeiDay,
  fromTaipeiDateKey,
  getTaipeiDateKey,
  getTaipeiDay,
} from "@/helpers/dates";
import type { CalendarEvent, CalendarEventInternal } from "./calendar.types";
export type Source = {
  id: string;
  summary: string;
  accessRole: string;
  backgroundColor: string;
  selected?: boolean;
};
export type Metadata = {
  calendarId: string;
  id?: string;
  etag?: string;
  recurringEventId?: string;
  guests?: number;
  hangoutLink?: string;
  htmlLink?: string;
};
type When = { date?: string; dateTime?: string };
type Item = Omit<Metadata, "calendarId"> & {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  start: When;
  end: When;
};
export type Batch = { id: string; error?: string; events: Item[] };
export const writable = (c: Source) =>
  ["owner", "writer"].includes(c.accessRole);
export function paletteColor(input: string, colors: string[]) {
  const channels = (value: string) =>
    [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  const target = channels(input);
  const distance = (color: string) =>
    channels(color).reduce((sum, n, i) => sum + (n - target[i]) ** 2, 0);
  return colors.reduce(
    (a, b) => (distance(b) < distance(a) ? b : a),
    colors[0],
  );
}
/** Google descriptions may be HTML; the calendar shows plain text. */
export function plainText(value?: string) {
  if (!value || !/<[a-z/][^>]*>|&[a-z#0-9]+;/i.test(value)) return value;
  const html = value.replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, "$&\n");
  return (
    new DOMParser()
      .parseFromString(html, "text/html")
      .body.textContent?.replace(/\n{3,}/g, "\n\n")
      .trim() ?? ""
  );
}
export function convert(
  item: Item,
  source: Source,
  color: string,
  fallback: string,
): CalendarEventInternal {
  const { start, end, summary, description, location, ...meta } = item;
  const finish = end.date
    ? endOfTaipeiDay(addTaipeiDays(fromTaipeiDateKey(end.date), -1))
    : new Date(end.dateTime!);
  return {
    id: "google:" + source.id + ":" + item.id,
    title: summary || fallback,
    details: plainText(description),
    location,
    tag: "Event",
    color,
    readonly: !writable(source),
    repeat: null,
    allDay: !!start.date,
    start: start.date
      ? fromTaipeiDateKey(start.date)
      : new Date(start.dateTime!),
    end: finish,
    actualEnd: finish,
    external: { name: source.summary },
    google: { ...meta, calendarId: source.id },
  };
}
export function ruleFor({ repeat: r, start, allDay }: CalendarEvent) {
  if (!r) return;
  const days = [...new Set([getTaipeiDay(start), ...(r.weekdays ?? [])])].map(
    (n) => ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][n],
  );
  const until = endOfTaipeiDay(new Date(r.value));
  const bound =
    r.mode === "count"
      ? "COUNT=" + r.value
      : "UNTIL=" +
        (allDay
          ? getTaipeiDateKey(until)
          : until.toISOString().replace(/\.\d+Z/, "Z")
        ).replace(/[-:]/g, "");
  return (
    "RRULE:FREQ=" +
    r.type.toUpperCase() +
    ";INTERVAL=" +
    r.interval +
    (r.type === "weekly" ? ";BYDAY=" + days.join(",") : "") +
    ";" +
    bound
  );
}
