import { useGoogleWindow } from "./useGoogleCalendar";
import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLiveTimetable } from "./useLiveTimetable";
import { sourceColors } from "./sourceColors";
import {
  getTaipeiDateKey,
  getTaipeiAcademicCalendarQuery,
} from "@/helpers/dates";
import useCalendarSources from "@/hooks/useCalendarSources";
import { useExternalCalendars } from "./useExternalCalendars";
import useDictionary from "@/dictionaries/useDictionary";
import { useCalendar } from "./calendar_hook";
import { toAcademicCalendarEvents } from "./academicCalendarEvents";
import client from "@/config/api";
import type { EventData } from "@/types/calendar_event";
export function useCalendarRange(
  dates: Date[],
  today = false,
  includeAcademic = true,
) {
  const { events: local, replicationStatus, google } = useCalendar();
  const clientCache = useQueryClient();

  const { visible: v } = useCalendarSources();
  const mine = v.mine,
    showAcademicCalendar = includeAcademic && (v.academic || v.selection);
  const dict = useDictionary();
  const first = dates[0],
    last = dates.at(-1)!;
  const feeds = useExternalCalendars(first, last, today);
  const live = useLiveTimetable(first, last, local);
  const googleRange = useGoogleWindow(google, first, last, today);
  const start = getTaipeiDateKey(first),
    end = getTaipeiDateKey(last);
  const academic = useQuery<EventData[]>({
    queryKey: ["event", start, end],
    enabled: showAcademicCalendar,
    retry: 1,
    queryFn: async () => {
      const query = getTaipeiAcademicCalendarQuery(start, end);
      if (!query) return [];
      const res = await client.acacalendar.$get({ query });
      if (!res.ok) throw Error(res.statusText);
      return res.json();
    },
  });
  const convertSchool = (data: EventData[]) =>
    toAcademicCalendarEvents(
      data,
      "var(--color-nthu-event)",
      (p) => dict.course.selection_period.phases[p.phase],
    )
      .filter((e) => (e.sourceId === "selection" ? v.selection : v.academic))
      .map((e) =>
        e.sourceId === "selection"
          ? { ...e, color: sourceColors.selection }
          : e,
      );
  const school = useMemo(
    () => (showAcademicCalendar ? convertSchool(academic.data ?? []) : []),
    [academic.data, showAcademicCalendar, dict, v.selection, v.academic],
  );
  const events = useMemo(
    () => [...live.events, ...school, ...feeds.events, ...googleRange.events],
    [live.events, school, feeds.events, googleRange.events],
  );
  const sources: CalendarSource[] = feeds.results.flatMap((result, i) =>
    feeds.calendars[i].hidden
      ? []
      : [{ name: feeds.calendars[i].name, result }],
  );
  sources.push(...googleRange.sources);
  if (v.timetable)
    sources.push({
      name: dict.calendar.eco.timetable,
      result: {
        isLoading: live.isLoading || live.holidays.isLoading,
        isError: !!live.error || live.holidays.isError,
      },
    });
  if (v.dates)
    sources.push({
      name: dict.calendar.eco.dates,
      result: { isLoading: live.dates.isLoading, isError: !!live.dates.error },
    });
  if (showAcademicCalendar)
    sources.push({
      name: v.academic
        ? dict.calendar.eco.academic
        : dict.calendar.eco.selection,
      result: academic,
    });
  if (mine)
    sources.push({
      name: dict.calendar.eco.mine,
      result: {
        isLoading: replicationStatus === "syncing",
        isError: replicationStatus === "error",
      },
    });
  function searchEvents() {
    const cached = showAcademicCalendar
      ? clientCache
          .getQueriesData<EventData[]>({ queryKey: ["event"] })
          .flatMap(([, data]) => convertSchool(data ?? []))
      : [];
    return [
      ...new Map(
        [...events, ...cached, ...feeds.allEvents()].map((e) => [e.id, e]),
      ).values(),
    ];
  }
  return {
    events,
    sources,
    searchEvents,
    courseMap: live.courseMap,
    getCourseDateForDay: live.dates.getCourseDateForDay,
    loading: sources.some((s) => s.result.isLoading),
    error:
      (showAcademicCalendar ? academic.error : null) ??
      (v.timetable || v.dates ? live.error : null) ??
      (v.dates ? live.dates.error : null) ??
      (v.timetable ? live.holidays.error : null),
    feedsFailed:
      googleRange.sources.some((s) => s.result.isError) ||
      feeds.results.some((r) => r.isError && r.fetchStatus !== "paused"),
  };
}
export type CalendarSource = {
  name: string;
  result: { isError: boolean; isLoading: boolean };
};
