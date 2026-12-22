import useCalendarSources from "@/hooks/useCalendarSources";
import { TaBadge } from "../Timetable/TaBadge";
import { useMemo } from "react";
import { allDayLayout } from "./allDayLayout";
import { EventPopover } from "./EventPopover";
import { EventSource } from "./EventSource";
import { eventTint } from "./CalendarRange";
import { formatTaipei } from "@/helpers/dates";
import { useSettings } from "@/hooks/contexts/settings";
import { getLocale } from "@/helpers/dateLocale";
import useCourseDates from "@/hooks/useCourseDates";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import type { DisplayCalendarEvent } from "./calendar.types";

export function useGridLabels() {
  const { language } = useSettings();
  const { visible } = useCalendarSources();
  const { courses } = useUserTimetable();
  const ids = useMemo(() => Object.values(courses).flat(), [courses]);
  const { getCourseDateForDay } = useCourseDates(ids);
  return {
    label: (day: Date, pattern = "EEE") =>
      formatTaipei(day, pattern, { locale: getLocale(language) }),
    special: (e: DisplayCalendarEvent) =>
      visible.dates && e.courseId
        ? getCourseDateForDay(e.courseId, e.displayStart)
        : null,
  };
}
export function GridStrip({
  event,
  style,
  cancelled,
}: {
  event: DisplayCalendarEvent;
  style?: React.CSSProperties;
  cancelled?: boolean;
}) {
  return (
    <EventPopover event={event}>
      <button
        className="relative flex h-5 w-full min-w-0 items-center gap-1 overflow-hidden rounded px-1 text-left text-xs hover:brightness-95"
        style={{ ...eventTint(event.color), ...style }}
      >
        {!event.allDay && (
          <span className="hidden text-[10px] 2xl:inline">
            {formatTaipei(event.displayStart, "HH:mm")}
          </span>
        )}
        <span className={cancelled ? "truncate line-through" : "truncate"}>
          {event.isTa && <TaBadge />}
          {event.title}
        </span>
        <span className="ml-auto hidden max-w-[35%] truncate 2xl:block">
          {!event.isTa && <EventSource event={event} />}
        </span>
      </button>
    </EventPopover>
  );
}
export function Spans({
  bars,
  columns,
  limit,
  top = 0,
}: {
  bars: ReturnType<typeof allDayLayout>;
  columns: number;
  limit: number;
  top?: number;
}) {
  return (
    <>
      {bars
        .filter((e) => e.gridRowStart <= limit)
        .map((e) => (
          <GridStrip
            key={e.id + +e.displayStart}
            event={e}
            style={{
              position: "absolute",
              top: top + (e.gridRowStart - 1) * 22,
              left: ((e.gridColumnStart - 1) * 100) / columns + "%",
              width: "calc(" + (e.span * 100) / columns + "% - 2px)",
            }}
          />
        ))}
    </>
  );
}
