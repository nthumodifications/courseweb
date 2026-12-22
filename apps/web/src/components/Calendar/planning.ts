import { scheduleTimeSlots } from "@courseweb/shared";
import {
  addTaipeiDays,
  endOfTaipeiDay,
  formatTaipei,
  fromTaipeiDateKey,
  isTaipeiDateKey,
  startOfTaipeiDay,
} from "@/helpers/dates";
import { eventsToDisplay } from "./calendar_utils";
import type { CalendarEventInternal } from "./calendar.types";

const minute = 60000;
const at = (day: Date, minutes: number) => new Date(+day + minutes * minute);
const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const relative =
  /^(today\b|tomorrow\b|\u4eca\u5929|\u660e\u5929|\u5f8c\u5929)/i;
const weekday =
  /^(?:(?:\u9031|\u5468|\u661f\u671f)([\u65e5\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u5929])|(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?\b)/i;
function parseDay(text: string, today: Date) {
  const iso = text.match(/^\d{4}-\d\d-\d\d\b/)?.[0];
  if (iso && isTaipeiDateKey(iso))
    return { day: fromTaipeiDateKey(iso), length: iso.length };
  const offset = text.match(relative)?.[0];
  if (offset)
    return {
      day: addTaipeiDays(
        today,
        /^(today|\u4eca)/i.test(offset) ? 0 : offset === "\u5f8c\u5929" ? 2 : 1,
      ),
      length: offset.length,
    };
  const match = text.match(weekday);
  if (!match) return { day: today, length: 0 };
  const index = match[1]
    ? "\u65e5\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u5929".indexOf(match[1])
    : days.indexOf(match[2].toLowerCase());
  return {
    day: addTaipeiDays(
      today,
      (index + 7 - Number(formatTaipei(today, "i"))) % 7,
    ),
    length: match[0].length,
  };
}
const clock =
  /^(am|pm|\u4e0a\u5348|\u4e0b\u5348|\u665a\u4e0a|\u4e2d\u5348)?\s*(\d{1,2})(?::(\d\d)|[\u9ede\u70b9](?:(\d{1,2})\u5206?|\u534a)?)?\s*(am|pm)?(?!\d)/i;
function parseClock(text: string, inherit = false) {
  const m = text.match(clock);
  if (!m || (!m[1] && !m[5] && !/[:\u9ede\u70b9]/.test(m[0]))) return;
  const hour = Number(m[2]),
    minutes = Number(m[3] ?? m[4] ?? (m[0].includes("\u534a") ? 30 : 0));
  const marker = m[1] || m[5];
  if (hour > 23 || minutes > 59 || (marker && (hour === 0 || hour > 12)))
    return;
  const pm = marker ? /pm|\u4e0b|\u665a|\u4e2d/i.test(marker) : inherit;
  return {
    length: m[0].length,
    pm,
    time: ((marker || pm ? hour % 12 : hour) + (pm ? 12 : 0)) * 60 + minutes,
  };
}
function periodRange(text: string) {
  const match = text.match(/^(?:periods?\s+)?([1-9nabcd]+)(?=\s|$)/i);
  if (!match || (!/\d/.test(match[1]) && match[0] === match[1])) return;
  const slots = [...match[1].toLowerCase()].map((code) =>
    scheduleTimeSlots.findIndex((s) => s.time === code),
  );
  if (!slots.every((s, i) => s === slots[0] + i)) return;
  const minutes = (time: string) =>
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return {
    length: match[0].length,
    start: minutes(scheduleTimeSlots[slots[0]].start),
    end: minutes(scheduleTimeSlots[slots.at(-1)!].end),
  };
}
export function quickDraft(input: string, now: Date) {
  const normalized = input.normalize("NFKC").trim();
  const location = normalized.match(/(?:^|\s)@(.+)$/)?.[1]?.trim() ?? "";
  const text = normalized.replace(/(?:^|\s)@.+$/, "").trim();
  const { day, length } = parseDay(text, startOfTaipeiDay(now));
  const rest = text.slice(length).trim();
  const first = parseClock(rest);
  const periods = length ? periodRange(rest) : undefined;
  const base = {
    location,
    title: rest,
    start: day,
    end: endOfTaipeiDay(day),
    allDay: true,
  };
  if (periods)
    return {
      ...base,
      title: rest.slice(periods.length).trim(),
      allDay: false,
      start: at(day, periods.start),
      end: at(day, periods.end),
    };
  if (!first) return base;
  let title = rest.slice(first.length).trim();
  const separator = title.match(/^(?:-|–|to\b|\u5230|\u81f3)\s*/i);
  const last =
    separator && parseClock(title.slice(separator[0].length), first.pm);
  if (separator && !last) return base;
  if (last && separator)
    title = title.slice(separator[0].length + last.length).trim();
  const end = last
    ? last.time + (last.time <= first.time ? 1440 : 0)
    : first.time + 60;
  return {
    ...base,
    title,
    allDay: false,
    start: at(day, first.time),
    end: at(day, end),
  };
}

/** Gaps of 30+ minutes between 08:00 and 22:00 that have not passed yet. */
export function freeSlots(
  days: Date[],
  events: CalendarEventInternal[],
  now?: Date,
) {
  const halfHour = 30 * minute;
  const earliest = now ? Math.ceil(+now / halfHour) * halfHour : 0;
  const busy = eventsToDisplay(events, days[0], endOfTaipeiDay(days.at(-1)!))
    .filter((e) => !e.allDay || (!e.courseId && e.tag !== "NTHU"))
    .sort((a, b) => +a.displayStart - +b.displayStart);
  return days.flatMap((day) => {
    const result: { start: Date; end: Date; allDay: false }[] = [];
    let cursor = new Date(Math.max(+at(startOfTaipeiDay(day), 480), earliest));
    const limit = at(startOfTaipeiDay(day), 1320);
    function gap(end: Date) {
      if (+end - +cursor >= 30 * minute)
        result.push({ start: cursor, end, allDay: false });
    }
    for (const e of busy) {
      if (e.displayEnd <= cursor) continue;
      if (e.displayStart >= limit) break;
      gap(e.displayStart);
      cursor = e.displayEnd;
    }
    gap(limit);
    return result;
  });
}
