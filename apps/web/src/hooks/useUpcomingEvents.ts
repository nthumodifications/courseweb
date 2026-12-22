import { useEventsWithSubscriptions } from "@/components/Calendar/useExternalCalendars";
import { useMemo } from "react";
import { format } from "date-fns";
import { fromZonedTime } from "date-fns-tz";
import { useQuery } from "@tanstack/react-query";
import { EventData } from "@/types/calendar_event";
import { MinimalCourse } from "@/types/courses";
import {
  CalendarEventInternal,
  DisplayCalendarEvent,
} from "@/components/Calendar/calendar.types";
import { getRepeatedStartDays } from "@/components/Calendar/calendar_utils";
import { toAcademicCalendarEvents } from "@/components/Calendar/academicCalendarEvents";
import { displayTaEvent } from "@/components/Calendar/taEvents";
import { timetableToCalendarEvent } from "@/components/Calendar/timetableToCalendarEvent";
import { createTimetableFromCourses } from "@/helpers/timetable";
import { filterHiddenCourses } from "@/helpers/timetableVisibility";
import { useCalendar } from "@/components/Calendar/calendar_hook";
import client from "@/config/api";
import useCourseDates, { CourseDate } from "@/hooks/useCourseDates";
import useTime from "@/hooks/useTime";
import useDictionary from "@/dictionaries/useDictionary";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { contentLanguage } from "@/helpers/contentLanguage";
import { useSettings } from "@/hooks/contexts/settings";
import { useSemesters } from "@/hooks/useSemesters";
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
const DATE_KEY_FORMAT = "yyyy-MM-dd";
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
        source === "class" && course
          ? getCourseDateForDay(course.raw_id, occurrenceStart)
          : null;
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
        ...(source === "calendar" || source === "class"
          ? {
              calendarEvent: toDisplayCalendarEvent(
                event,
                occurrenceStart,
                occurrenceEnd,
              ),
            }
          : {}),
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
  const semesterInfo = useSemesters();
  const clock = useTime(60 * 1000);
  const { events: localEvents } = useCalendar();
  const {
    courses,
    colorMap,
    getSemesterCourses,
    preferences,
    isLoading: timetableLoading,
    error: timetableError,
  } = useUserTimetable();
  const { language, showAcademicCalendar } = useSettings();
  const dict = useDictionary();
  const enrolledCourseIds = useMemo(
    () => Object.values(courses).flat(),
    [courses],
  );
  const { getCourseDateForDay } = useCourseDates(enrolledCourseIds);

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
    combined: calendarEvents,
    loading: feedsLoading,
    failed: feedsFailed,
  } = useEventsWithSubscriptions(
    localEvents,
    windowStart,
    new Date(+windowEnd - 1),
    !options.calendarPage,
  );
  const includeAcademicCalendar =
    showAcademicCalendar && (options.includeAcademicCalendar ?? true);

  const startKey = getTaipeiDateKey(windowStart);
  const endKey = getTaipeiDateKey(windowEnd);
  const {
    data: academicCalendar = [],
    isLoading: academicLoading,
    error: academicError,
  } = useQuery<EventData[], Error>({
    queryKey: ["academic-calendar", startKey, endKey],
    queryFn: async () => {
      const response = await client.acacalendar.$get({
        query: {
          start: toAcademicCalendarBoundary(startKey),
          end: toAcademicCalendarBoundary(endKey),
        },
      });
      if (!response.ok) throw Error(response.statusText);
      return response.json();
    },
    enabled: includeAcademicCalendar,
    retry: 1,
  });

  const semesters = useMemo(
    () =>
      semesterInfo.filter((semester) => {
        // semesterInfo stores calendar dates as local Date objects. Read the
        // source date fields, then make the Taipei boundary explicit.
        const range = getTaipeiDateRange(
          format(semester.begins, DATE_KEY_FORMAT),
          format(semester.ends, DATE_KEY_FORMAT),
        );
        return (
          range !== null && range.end > windowStart && range.start < windowEnd
        );
      }),
    [windowEnd, windowStart],
  );
  const timetableData = useMemo(
    () =>
      semesters.flatMap((semester) =>
        createTimetableFromCourses(
          filterHiddenCourses(
            getSemesterCourses(semester.id),
            preferences.hiddenCourses,
          ) as MinimalCourse[],
          colorMap,
        ),
      ),
    [colorMap, getSemesterCourses, preferences.hiddenCourses, semesters],
  );
  const classEvents = useMemo(
    () =>
      timetableToCalendarEvent(timetableData, language).flatMap((event) =>
        displayTaEvent(
          {
            ...event,
            actualEnd: event.repeat ? new Date(event.repeat.value) : event.end,
          },
          preferences,
        ),
      ),
    [language, timetableData, preferences],
  );
  const dayStarts = useMemo(
    () =>
      Array.from({ length: windowDays }, (_, index) =>
        addTaipeiDays(windowStart, index),
      ),
    [windowDays, windowStart],
  );

  const rawEvents = useMemo(() => {
    const descriptors: EventDescriptor[] = [
      ...calendarEvents.map((event) => ({
        event,
        source: "calendar" as const,
      })),
      ...classEvents
        .filter(
          (e) =>
            !options.calendarPage ||
            !calendarEvents.some((existing) => existing.id === e.id),
        )
        .map((event) => ({
          event,
          source: "class" as const,
          course: timetableData.find(
            (slot) => slot.course.raw_id === event.courseId,
          )?.course,
        })),
    ];
    const expandedEvents = descriptors.flatMap((descriptor) =>
      expandCalendarEvent(
        descriptor,
        windowStart,
        windowEnd,
        getCourseDateForDay,
      ),
    );

    const courseDateEvents: BaseUpcomingEvent[] = [];
    const seenCourseDates = new Set<string>();
    for (const dayStart of dayStarts) {
      for (const slot of timetableData) {
        const courseDate = getCourseDateForDay(slot.course.raw_id, dayStart);
        if (!courseDate) continue;
        const dateKey = getTaipeiDateKey(dayStart);
        const id = `course-date:${slot.course.raw_id}:${dateKey}:${courseDate.type}:${courseDate.title}`;
        if (seenCourseDates.has(id)) continue;
        seenCourseDates.add(id);
        const title = courseDate.title || courseDate.type;
        const courseName =
          contentLanguage(language) === "zh"
            ? slot.course.name_zh
            : slot.course.name_en;
        courseDateEvents.push({
          id,
          source: "course-date",
          title: `${courseName} · ${title}`,
          start: dayStart,
          end: addTaipeiDays(dayStart, 1),
          allDay: true,
          color: "hsl(var(--muted-foreground))",
          courseId: slot.course.raw_id,
          course: slot.course,
          courseDate: { type: courseDate.type, title: courseDate.title },
        });
      }
    }

    const academicEvents: BaseUpcomingEvent[] = includeAcademicCalendar
      ? toAcademicCalendarEvents(
          academicCalendar.filter(
            (event) => event.summary && isTaipeiDateKey(event.date),
          ),
          "var(--color-nthu-event)",
          (period) => dict.course.selection_period.phases[period.phase],
        ).map((event) => ({
          id: `academic:${event.id}`,
          source: "academic" as const,
          calendarEvent: toDisplayCalendarEvent(event, event.start, event.end),
          title: event.title,
          start: event.start,
          end: event.end,
          allDay: true,
          color: event.color,
        }))
      : [];

    return [...expandedEvents, ...courseDateEvents, ...academicEvents];
  }, [
    academicCalendar,
    calendarEvents,
    options.calendarPage,
    classEvents,
    dayStarts,
    getCourseDateForDay,
    includeAcademicCalendar,
    dict,
    language,
    timetableData,
    windowEnd,
    windowStart,
  ]);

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
    isLoading: academicLoading || timetableLoading || feedsLoading,
    feedsFailed,
    error: toError(academicError) ?? toError(timetableError),
  };
};

export default useUpcomingEvents;
