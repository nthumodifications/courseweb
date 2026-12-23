import type { CourseDate } from "@/hooks/useCourseDates";
import type { MinimalCourse } from "@/types/courses";
import type { Language } from "@/types/settings";
import { sourceColors } from "./sourceColors";
import { format } from "date-fns";
import { semesterInfo } from "@courseweb/shared";
import { datedEvents } from "@/helpers/datedItems";
import {
  isTaipeiDateKey,
  endOfTaipeiDay,
  fromTaipeiDateKey,
  getTaipeiDateKey,
  startOfTaipeiDay,
} from "@/helpers/dates";
import type { CustomTimetableStorage } from "@/types/timetable";
import type { CalendarEventInternal as Event } from "./calendar.types";
import { firstClassDate } from "./timetableToCalendarEvent";
import { eventsToDisplay } from "./calendar_utils";

export function customEvents(items: CustomTimetableStorage): Event[] {
  return Object.entries(items).flatMap(([id, list]) => {
    const semester = semesterInfo.find((s) => s.id === id);
    return list.flatMap((item) => {
      const sourceId = item.id.startsWith("custom-talk-")
        ? ("talks" as const)
        : ("timetable" as const);
      if (item.date)
        return datedEvents([item]).map((e) => ({ ...e, sourceId }));
      if (!semester) return [];
      const until = fromTaipeiDateKey(format(semester.ends, "yyyy-MM-dd"));
      return item.slots.flatMap((slot, i) => {
        const date = format(
          firstClassDate(semester.begins, slot.day),
          "yyyy-MM-dd",
        );
        return datedEvents([{ ...item, date, slots: [slot] }]).map((e) => ({
          ...e,
          id: item.id + "-" + i,
          sourceId,
          actualEnd: until,
          repeat: {
            type: "weekly" as const,
            mode: "date" as const,
            interval: 1,
            value: +until,
          },
        }));
      });
    });
  });
}

// Index only real occurrences, after recurrence cutoffs and exceptions.
// An edited copy retains its slot ID, even when its time changes.
export function liveOccurrences(
  live: Event[],
  copies: Event[],
  first: Date,
  last: Date,
  holidays: string[],
): Event[] {
  const start = startOfTaipeiDay(first),
    end = endOfTaipeiDay(last);
  const closed = new Set(holidays);
  const key = (e: Event, date: Date) =>
    e.courseId + ":" + getTaipeiDateKey(date);
  const index = new Map<string, ReturnType<typeof eventsToDisplay>>();
  for (const e of eventsToDisplay(copies, start, end)) {
    const k = key(e, e.displayStart);
    const group = index.get(k) ?? [];
    group.push(e);
    index.set(k, group);
  }
  return eventsToDisplay(live, start, end).flatMap((e) => {
    const { displayStart, displayEnd } = e;
    if (closed.has(getTaipeiDateKey(displayStart))) return [];
    const matches = index.get(key(e, displayStart));
    if (
      matches?.some(
        (c) =>
          c.id === e.id ||
          c.parentId === e.id ||
          (c.displayStart < displayEnd && c.displayEnd > displayStart),
      )
    )
      return [];
    return [
      {
        ...e,
        id: "live-" + e.id + "-" + +displayStart,
        readonly: true,
        sourceId: "timetable" as const,
        start: displayStart,
        end: displayEnd,
        repeat: null,
        actualEnd: displayEnd,
      },
    ];
  });
}

export function importantDates(
  dates: CourseDate[],
  courseMap: Map<string, MinimalCourse>,
  language: Language,
) {
  const result: Event[] = [];
  const seen = new Set<number>();
  for (const d of dates) {
    const course = courseMap.get(d.raw_id);
    if (seen.has(d.id) || !course || !isTaipeiDateKey(d.date)) continue;
    seen.add(d.id);
    const start = fromTaipeiDateKey(d.date),
      end = endOfTaipeiDay(start);
    result.push({
      id: "date-" + d.raw_id + "-" + d.id,
      sourceId: "dates",
      courseId: d.raw_id,
      courseDate: { type: d.type, title: d.title },
      title:
        (language === "en" ? course.name_en : course.name_zh) +
        " · " +
        (d.title || d.type),
      allDay: true,
      start,
      end,
      actualEnd: end,
      readonly: true,
      tag: "course",
      repeat: null,
      color: sourceColors.dates,
    });
  }
  return result;
}
