import useCalendarSources from "@/hooks/useCalendarSources";
import type { MinimalCourse } from "@/types/courses";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSemesterRevision } from "@/hooks/useSemesters";
import { useSettings } from "@/hooks/contexts/settings";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import useCourseDates from "@/hooks/useCourseDates";
import { filterHiddenCourses } from "@/helpers/timetableVisibility";
import { createTimetableFromCourses } from "@/helpers/timetable";
import {
  getTaipeiAcademicCalendarQuery,
  getTaipeiDateKey,
} from "@/helpers/dates";
import client from "@/config/api";
import { displayTaEvent } from "./taEvents";
import { timetableToCalendarEvent } from "./timetableToCalendarEvent";
import { importantDates, customEvents, liveOccurrences } from "./liveTimetable";

import type { CalendarEventInternal as Event } from "./calendar.types";

export function useLiveTimetable(first: Date, last: Date, local: Event[]) {
  const revision = useSemesterRevision();
  const { language } = useSettings();
  const { visible } = useCalendarSources();
  const {
    courses,
    getSemesterCourses,
    preferences,
    colorMap,
    customItems,
    isLoading,
    error,
  } = useUserTimetable();
  const courseMap = useMemo(
    () =>
      new Map(
        filterHiddenCourses(
          Object.keys(courses).flatMap((semester) =>
            getSemesterCourses(semester),
          ) as MinimalCourse[],
          preferences.hiddenCourses,
        ).map((c) => [c.raw_id, c]),
      ),
    [courses, getSemesterCourses, preferences.hiddenCourses],
  );
  const ids = useMemo(() => [...courseMap.keys()], [courseMap]);
  const dates = useCourseDates(visible.dates ? ids : []);
  const generated = useMemo(
    () =>
      timetableToCalendarEvent(
        createTimetableFromCourses([...courseMap.values()], colorMap),
        language,
      ).flatMap((e) =>
        displayTaEvent(
          { ...e, actualEnd: e.repeat ? new Date(e.repeat.value) : e.end },
          preferences,
        ),
      ),
    [courseMap, colorMap, language, preferences, revision],
  );
  const start = getTaipeiDateKey(first),
    end = getTaipeiDateKey(last);
  const holidays = useQuery({
    queryKey: ["no-class-dates", start, end],
    enabled: visible.timetable && generated.length > 0,
    staleTime: 3600000,
    retry: 1,
    queryFn: async () => {
      const query = getTaipeiAcademicCalendarQuery(start, end)!;
      const res = await client.acacalendar["no-class-dates"].$get({ query });
      if (!res.ok) throw Error(res.statusText);
      return res.json();
    },
  });
  const custom = useMemo(
    () => customEvents(customItems),
    [customItems, revision],
  );
  const events = useMemo(() => {
    const copies = local.filter((e) => e.courseId);
    const result = local.filter((e) => !e.courseId && visible.mine);
    if (visible.timetable)
      result.push(
        ...copies,
        ...liveOccurrences(generated, copies, first, last, holidays.data ?? []),
      );
    result.push(...custom.filter((e) => visible[e.sourceId!]));
    if (visible.dates)
      result.push(...importantDates(dates.data, courseMap, language));
    return result;
  }, [
    local,
    visible.mine,
    visible.timetable,
    visible.talks,
    visible.dates,
    generated,
    +first,
    +last,
    holidays.data,
    custom,
    dates.data,
    courseMap,
    language,
  ]);
  return { events, courseMap, dates, holidays, isLoading, error };
}
