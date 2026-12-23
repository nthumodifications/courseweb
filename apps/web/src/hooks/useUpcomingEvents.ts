import { useCalendarRange } from "@/components/Calendar/useCalendarRange";
import { useMemo } from "react";
import { fromZonedTime } from "date-fns-tz";
import { MinimalCourse } from "@/types/courses";
import {
  CalendarEventInternal,
  DisplayCalendarEvent,
} from "@/components/Calendar/calendar.types";
import { getRepeatedStartDays } from "@/components/Calendar/calendar_utils";
import type { CourseDate } from "@/hooks/useCourseDates";
import useTime from "@/hooks/useTime";
import {
  addTaipeiDays,
  fromTaipeiDateKey,
  getTaipeiDateKey,
  getTaipeiDateRange,
  isTaipeiDateKey,
  TAIPEI_TIME_ZONE,
  toAcademicCalendarBoundary,
} from "@/helpers/dates";

export const UPCOMING_TIME_ZONE = TAIPEI_TIME_ZONE;
export {
  addTaipeiDays,
  fromTaipeiDateKey,
  getTaipeiDateKey,
  getTaipeiDateRange,
  isTaipeiDateKey,
  toAcademicCalendarBoundary,
};
const MINUTE_IN_MS = 60 * 1000;

export type UpcomingEventSource =
  | "calendar"
  | "class"
  | "academic"
  | "course-date";

export type UpcomingEventState = "past" | "in-progress" | "upcoming";

export type UpcomingEvent = {
  id: string;
  source: UpcomingEventSource;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  state: UpcomingEventState;
  startsInMinutes: number;
  location?: string;
  details?: string;
  color?: string;
  courseId?: string;
  isTa?: boolean;
  course?: MinimalCourse;
  courseDate?: Pick<CourseDate, "type" | "title">;
  calendarEvent?: DisplayCalendarEvent;
};

export type UpcomingDayGroup = {
  kind: "day" | "range";
  days: Date[];
};

export const groupConsecutiveEmptyDays = (
  days: Date[],
  isEmpty: (day: Date) => boolean,
): UpcomingDayGroup[] => {
  const groups: UpcomingDayGroup[] = [];
  let emptyDays: Date[] = [];

  const flushEmptyDays = () => {
    if (emptyDays.length === 0) return;
    groups.push({
      kind: emptyDays.length === 1 ? "day" : "range",
      days: emptyDays,
    });
    emptyDays = [];
  };

  for (const day of days) {
    if (isEmpty(day)) {
      emptyDays.push(day);
    } else {
      flushEmptyDays();
      groups.push({ kind: "day", days: [day] });
    }
  }

  flushEmptyDays();
  return groups;
};

export type UseUpcomingEventsOptions = {
  calendarPage?: boolean;
  windowDays?: number;
  start?: Date;
  now?: Date;
  includeAcademicCalendar?: boolean;
  includePast?: boolean;
};

export type UseUpcomingEventsResult = {
  events: UpcomingEvent[];
  nextEvent: UpcomingEvent | null;
  windowStart: Date;
  windowEnd: Date;
  isLoading: boolean;
  error: Error | null;
  feedsFailed: boolean;
};

type BaseUpcomingEvent = Omit<UpcomingEvent, "state" | "startsInMinutes">;

export type EventDescriptor = {
  event: CalendarEventInternal;
  source: UpcomingEventSource;
  course?: MinimalCourse;
};

export const getTaipeiDayStart = (date: Date) =>
  fromTaipeiDateKey(getTaipeiDateKey(date));

const isExcludedOccurrence = (event: CalendarEventInternal, start: Date) => {
  const dateKey = getTaipeiDateKey(start);
  return (event.excludedDates ?? []).some(
    (excludedDate) => getTaipeiDateKey(excludedDate) === dateKey,
  );
};

const toDisplayCalendarEvent = (
  event: CalendarEventInternal,
  start: Date,
  end: Date,
): DisplayCalendarEvent => ({
  ...event,
  start,
  end,
  displayStart: start,
  displayEnd: end,
});

export const expandCalendarEvent = (
  descriptor: EventDescriptor,
  windowStart: Date,
  windowEnd: Date,
  getCourseDateForDay: (rawId: string, day: Date) => CourseDate | null,
): BaseUpcomingEvent[] => {
  const { event, source, course } = descriptor;
  const duration = Math.max(event.end.getTime() - event.start.getTime(), 1);
  const occurrences: BaseUpcomingEvent[] = [];
  const occurrenceStarts = getRepeatedStartDays(event, windowStart, windowEnd);

  for (const occurrenceStart of occurrenceStarts) {
    const occurrenceEnd = new Date(occurrenceStart.getTime() + duration);
    if (occurrenceStart >= windowEnd) break;

    if (
      occurrenceStart < windowEnd &&
      occurrenceEnd > windowStart &&
      !isExcludedOccurrence(event, occurrenceStart)
    ) {
      const courseDate =
        event.courseDate ??
        (source === "class" && course
          ? getCourseDateForDay(course.raw_id, occurrenceStart)
          : null);
      occurrences.push({
        id: `${source}:${event.id}:${occurrenceStart.getTime()}`,
        source,
        title: event.title,
        start: occurrenceStart,
        end: occurrenceEnd,
        allDay: event.allDay,
        location: event.location,
        details: event.details,
        color: event.color,
        // Persisted events use null for hand-made entries; the UI type treats
        // an absent courseId as "not a course event".
        courseId: event.courseId ?? undefined,
        ...(event.isTa ? { isTa: true } : {}),
        ...(course ? { course } : {}),
        ...(courseDate
          ? {
              courseDate: {
                type: courseDate.type,
                title: courseDate.title,
              },
            }
          : {}),
        calendarEvent: toDisplayCalendarEvent(
          event,
          occurrenceStart,
          occurrenceEnd,
        ),
      });
    }
  }

  return occurrences;
};

const sourceOrder: Record<UpcomingEventSource, number> = {
  academic: 0,
  "course-date": 1,
  class: 2,
  calendar: 3,
};

const sortEvents = (a: UpcomingEvent, b: UpcomingEvent) => {
  const startDifference = a.start.getTime() - b.start.getTime();
  if (startDifference !== 0) return startDifference;
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  const sourceDifference = sourceOrder[a.source] - sourceOrder[b.source];
  if (sourceDifference !== 0) return sourceDifference;
  return a.id.localeCompare(b.id);
};

const toError = (error: unknown) => {
  if (error instanceof Error) return error;
  if (!error) return null;
  return new Error(String(error));
};

const useUpcomingEvents = (
  options: UseUpcomingEventsOptions = {},
): UseUpcomingEventsResult => {
  const clock = useTime(60000);
  const now = options.now ?? clock;
  const todayKey = getTaipeiDateKey(now);
  const defaultWindowStart = useMemo(
    () => fromZonedTime(`${todayKey}T00:00:00.000`, UPCOMING_TIME_ZONE),
    [todayKey],
  );
  const windowStart = options.start ?? defaultWindowStart;
  const windowDays = Math.max(1, Math.floor(options.windowDays ?? 7));
  const windowEnd = useMemo(
    () => addTaipeiDays(windowStart, windowDays),
    [windowStart, windowDays],
  );
  const {
    events: combined,
    courseMap,
    getCourseDateForDay,
    loading,
    error,
    feedsFailed,
  } = useCalendarRange(
    [windowStart, new Date(+windowEnd - 1)],
    !options.calendarPage,
    options.includeAcademicCalendar,
  );
  const rawEvents = useMemo(
    () =>
      combined.flatMap((event) => {
        const course = event.courseId
          ? courseMap.get(event.courseId)
          : undefined;
        const source =
          event.sourceId === "dates"
            ? "course-date"
            : event.courseId || event.sourceId === "timetable"
              ? "class"
              : event.sourceId === "academic" || event.sourceId === "selection"
                ? "academic"
                : "calendar";
        return expandCalendarEvent(
          { event, source, course },
          windowStart,
          windowEnd,
          getCourseDateForDay,
        );
      }),
    [combined, courseMap, getCourseDateForDay, windowStart, windowEnd],
  );
  const events = useMemo(() => {
    const withState = rawEvents.map((event): UpcomingEvent => {
      let state: UpcomingEventState = "past";
      if (event.start > now) state = "upcoming";
      else if (event.end > now) state = "in-progress";
      return {
        ...event,
        state,
        startsInMinutes:
          state === "upcoming"
            ? Math.max(
                0,
                Math.ceil(
                  (event.start.getTime() - now.getTime()) / MINUTE_IN_MS,
                ),
              )
            : 0,
      };
    });
    const visibleEvents = options.includePast
      ? withState
      : withState.filter((event) => event.state !== "past");
    return visibleEvents
      .filter((event) => event.start < windowEnd && event.end > windowStart)
      .sort(sortEvents);
  }, [now, options.includePast, rawEvents, windowEnd, windowStart]);

  const nextEvent = useMemo(
    () =>
      events.find((event) => event.state === "in-progress" && !event.allDay) ??
      events.find((event) => event.state === "upcoming" && !event.allDay) ??
      events.find((event) => event.state !== "past") ??
      null,
    [events],
  );

  return {
    events,
    nextEvent,
    windowStart,
    windowEnd,
    isLoading: loading,
    feedsFailed,
    error: toError(error),
  };
};

export default useUpcomingEvents;
