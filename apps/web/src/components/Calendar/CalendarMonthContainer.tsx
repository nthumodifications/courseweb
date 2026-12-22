import { allDayLayout } from "./allDayLayout";
import { useEventsWithSubscriptions } from "./useExternalCalendars";
import { TaBadge } from "@/components/Timetable/TaBadge";
import {
  endOfTaipeiDay,
  formatTaipei,
  getTaipeiAcademicCalendarQuery,
  getTaipeiDateKey,
  isSameTaipeiMonth,
  startOfTaipeiDay,
  isTaipeiToday,
} from "@/helpers/dates";
import { cn } from "@courseweb/ui";
import { useCalendar } from "./calendar_hook";
import { eventsToDisplay } from "@/components/Calendar/calendar_utils";
import { getContrastColor } from "@/helpers/colors";
import { EventPopover } from "./EventPopover";
import { useMediaQuery } from "usehooks-ts";
import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSettings } from "@/hooks/contexts/settings";
import client from "@/config/api";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import useCourseDates from "@/hooks/useCourseDates";
import { getLocale } from "@/helpers/dateLocale";
import useDictionary from "@/dictionaries/useDictionary";
import { toAcademicCalendarEvents } from "./academicCalendarEvents";
import type { EventData } from "@/types/calendar_event";

export const CalendarMonthContainer = ({
  displayMonth,
  onChangeView,
}: {
  displayMonth: Date[];
  onChangeView: (view: "week", date: Date) => void;
}) => {
  const { events: localEvents } = useCalendar();
  const events = useEventsWithSubscriptions(
    localEvents,
    displayMonth[0],
    displayMonth[displayMonth.length - 1],
  );
  const { language, showAcademicCalendar } = useSettings();
  const dict = useDictionary();
  const { courses } = useUserTimetable();
  const enrolledCourseIds = useMemo(
    () => Object.values(courses).flat(),
    [courses],
  );
  const { getCourseDateForDay } = useCourseDates(enrolledCourseIds);

  const isScreenMD = useMediaQuery("(min-width: 768px)");
  const rows_length = Math.ceil(displayMonth.length / 7);

  // Resolve the NTHU event color from the CSS custom property at render time so
  // that the color utility helper receives an
  // actual hex value rather than an unresolvable "var(...)" string.
  const nthuEventColor =
    typeof window !== "undefined"
      ? getComputedStyle(document.documentElement)
          .getPropertyValue("--color-nthu-event")
          .trim() || "#A973D9"
      : "#A973D9";

  const { data: academicCalendar = [] } = useQuery<EventData[]>({
    queryKey: [
      "event",
      getTaipeiDateKey(displayMonth[0]),
      getTaipeiDateKey(displayMonth.at(-1)!),
    ],
    queryFn: async () => {
      const query = getTaipeiAcademicCalendarQuery(
        getTaipeiDateKey(displayMonth[0]),
        getTaipeiDateKey(displayMonth.at(-1)!),
      );
      if (!query) return [];

      const res = await client.acacalendar.$get({
        query,
      });
      return res.json();
    },
    enabled: showAcademicCalendar,
  });
  const nthuCalendarEvents = useMemo(
    () =>
      toAcademicCalendarEvents(
        academicCalendar,
        nthuEventColor,
        (period) => dict.course.selection_period.phases[period.phase],
      ),
    [academicCalendar, dict.course.selection_period.phases, nthuEventColor],
  );
  const renderEventsInDay = useCallback(
    (day: Date, padding: number) => {
      const dayEvents = eventsToDisplay(
        events.filter((e) => !e.allDay),
        startOfTaipeiDay(day),
        endOfTaipeiDay(day),
      ).map((event) => {
        const courseDate = event.courseId
          ? getCourseDateForDay(event.courseId, day)
          : null;
        const isNoClass = courseDate?.type === "no_class";
        const textColor = isNoClass ? "#fff" : getContrastColor(event.color);
        return { ...event, textColor, courseDate, isNoClass };
      });

      const allSortedEvents = dayEvents.sort(
        (a, b) => +a.displayStart - +b.displayStart,
      );

      return (
        <div className="flex flex-col gap-0.5 mt-1" key={day.getTime()}>
          {new Array(padding).fill(0).map((_, index) => (
            <div
              key={index}
              className="w-full"
              style={{ height: isScreenMD ? 20 : 16 }}
            ></div>
          ))}
          {allSortedEvents.map((event, index) => (
            <EventPopover key={index} event={event}>
              <button
                type="button"
                className="rounded-md border-0 bg-transparent p-0.5 md:p-1 flex flex-row gap-1 items-center text-left hover:shadow-md cursor-pointer transition-shadow select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                style={{
                  background: event.isNoClass
                    ? "repeating-linear-gradient(-45deg, #9ca3af, #9ca3af 4px, #6b7280 4px, #6b7280 8px)"
                    : event.color,
                  color: event.textColor,
                  height: isScreenMD ? 20 : 16,
                  width: "100%",
                }}
              >
                {!event.isNoClass && (
                  <div className="hidden md:inline text-[10px] font-normal leading-none">
                    {formatTaipei(event.displayStart, "HH:mm", {
                      locale: getLocale(language),
                    })}
                  </div>
                )}
                <div className="text-xs leading-none whitespace-nowrap overflow-hidden">
                  {event.isTa && <TaBadge />}
                  {event.title}
                </div>
              </button>
            </EventPopover>
          ))}
        </div>
      );
    },
    [events, isScreenMD, getCourseDateForDay, language],
  );

  const renderAllDayEvents = (bars: ReturnType<typeof allDayLayout>) =>
    bars.map((event, index) => (
      <EventPopover key={index} event={event}>
        <button
          type="button"
          className="border-0 bg-transparent p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          style={{
            position: "absolute",
            top: `${33 + (event.gridRowStart - 1) * (isScreenMD ? 22 : 18)}px`,
            left: `calc(${((event.gridColumnStart - 1) * 100) / 7}%)`,
            width: `calc(${(event.span * 100) / 7}%)`,
          }}
        >
          <div
            className="bg-primary rounded-md p-0.5 md:p-1 flex flex-row gap-1 items-center hover:shadow-md cursor-pointer transition-shadow select-none"
            style={{
              background: event.color,
              color: getContrastColor(event.color),
            }}
          >
            <div className="text-xs leading-none whitespace-nowrap overflow-hidden">
              {event.isTa && <TaBadge />}
              {event.title}
            </div>
          </div>
        </button>
      </EventPopover>
    ));
  const renderRow = (day: Date, padding: number) => (
    <div
      key={+day}
      className={cn(
        "flex flex-col gap-1 min-h-[120px] border-t border-l border-border last:border-b last:border-r",
        isSameTaipeiMonth(day, displayMonth[15]) ? "" : "bg-foreground/5",
      )}
    >
      <button
        type="button"
        className={cn(
          "border-0 bg-transparent text-sm font-medium cursor-pointer p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          isTaipeiToday(day)
            ? "w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center"
            : "",
        )}
        aria-label={dict.calendar.accessibility.open_day.replace(
          "{date}",
          formatTaipei(day, "PPP", { locale: getLocale(language) }),
        )}
        onClick={() => onChangeView("week", day)}
      >
        {formatTaipei(day, "d", { locale: getLocale(language) })}
      </button>
      {renderEventsInDay(day, padding)}
    </div>
  );

  return (
    <div className="overflow-x-auto flex-1">
      <div className="flex flex-col md:min-w-0 h-full">
        <div className="grid grid-cols-7 gap-4">
          {displayMonth.slice(0, 7).map((day, index) => (
            <div
              key={index}
              className="text-muted-foreground text-sm font-medium text-center"
            >
              {formatTaipei(day, "EEE", { locale: getLocale(language) })}
            </div>
          ))}
        </div>
        <div
          className="grid flex-1"
          style={{ gridTemplateRows: `repeat(${rows_length}, 1fr)` }}
        >
          {Array.from({ length: rows_length }, (_, rowIndex) => {
            const week = displayMonth.slice(rowIndex * 7, rowIndex * 7 + 7);
            const bars = allDayLayout(
              showAcademicCalendar
                ? [...nthuCalendarEvents, ...events]
                : events,
              week,
            );
            return (
              <div key={rowIndex} className="grid grid-cols-7 relative">
                {renderAllDayEvents(bars)}
                {week.map((day, i) =>
                  renderRow(
                    day,
                    Math.max(
                      0,
                      ...bars
                        .filter(
                          (b) =>
                            b.gridColumnStart <= i + 1 &&
                            b.gridColumnStart + b.span > i + 1,
                        )
                        .map((b) => b.gridRowStart),
                    ),
                  ),
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
