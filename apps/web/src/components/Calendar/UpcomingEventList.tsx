import { EventSource } from "./EventSource";
import { FC, useMemo } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { Calendar, Clock } from "lucide-react";
import { cn } from "@courseweb/ui";
import { EventPopover } from "@/components/Calendar/EventPopover";
import useDictionary from "@/dictionaries/useDictionary";
import { getLocale } from "@/helpers/dateLocale";
import useTime from "@/hooks/useTime";
import {
  addTaipeiDays,
  getTaipeiDateKey,
  UPCOMING_TIME_ZONE,
  UpcomingEvent,
} from "@/hooks/useUpcomingEvents";
import { useSettings } from "@/hooks/contexts/settings";

type UpcomingEventListProps = {
  events: UpcomingEvent[];
  compact?: boolean;
  includeClasses?: boolean;
  showDayGroups?: boolean;
  maxEvents?: number;
  className?: string;
};

const EventRow: FC<{ event: UpcomingEvent; compact: boolean }> = ({
  event,
  compact,
}) => {
  const dict = useDictionary();
  const time = event.allDay
    ? dict.today.upcoming.all_day
    : `${formatInTimeZone(event.start, UPCOMING_TIME_ZONE, "HH:mm")}–${formatInTimeZone(event.end, UPCOMING_TIME_ZONE, "HH:mm")}`;
  const row = (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-md hover:bg-muted/60",
        compact ? "px-1 py-1" : "px-2 py-2",
      )}
    >
      <span
        className="w-1 shrink-0 self-stretch rounded-full bg-primary"
        style={{ backgroundColor: event.color }}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {event.title}
          </span>
          <span className="max-w-[35%] truncate rounded bg-muted px-1.5 text-[10px] text-muted-foreground">
            {event.calendarEvent ? (
              <EventSource event={event.calendarEvent} />
            ) : (
              dict.today.upcoming.source[event.source]
            )}
          </span>
        </div>
        <div className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
          {event.allDay ? (
            <Calendar className="size-3 shrink-0" />
          ) : (
            <Clock className="size-3 shrink-0" />
          )}
          <span className="whitespace-nowrap">{time}</span>
          {!compact && event.location && (
            <span className="truncate"> · {event.location}</span>
          )}
          {event.state === "in-progress" && (
            <span className="ml-auto shrink-0 text-[10px] text-primary">
              {dict.today.upcoming.in_progress}
            </span>
          )}
        </div>
      </div>
    </div>
  );

  return event.calendarEvent ? (
    <EventPopover event={event.calendarEvent}>{row}</EventPopover>
  ) : (
    row
  );
};

const UpcomingEventList: FC<UpcomingEventListProps> = ({
  events,
  compact = false,
  includeClasses = false,
  showDayGroups = true,
  maxEvents,
  className,
}) => {
  const { language, showAcademicCalendar } = useSettings();
  const dict = useDictionary();
  const now = useTime(60 * 1000);
  const visibleEvents = useMemo(
    () =>
      events
        .filter(
          (event) =>
            event.state !== "past" &&
            (includeClasses || event.source !== "class") &&
            (event.source !== "academic" || showAcademicCalendar),
        )
        .slice(0, maxEvents),
    [events, maxEvents, showAcademicCalendar, includeClasses],
  );
  const groups = useMemo(() => {
    const grouped = new Map<string, UpcomingEvent[]>();
    for (const event of visibleEvents) {
      const key = getTaipeiDateKey(event.start);
      const group = grouped.get(key) ?? [];
      group.push(event);
      grouped.set(key, group);
    }
    return grouped;
  }, [visibleEvents]);
  const todayKey = getTaipeiDateKey(now);
  const tomorrowKey = getTaipeiDateKey(addTaipeiDays(now, 1));

  if (visibleEvents.length === 0) return null;

  if (!showDayGroups) {
    return (
      <div className={cn("flex min-w-0 flex-col gap-1", className)}>
        {visibleEvents.map((event) => (
          <EventRow key={event.id} event={event} compact={compact} />
        ))}
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {Array.from(groups.entries()).map(([dateKey, group]) => {
        const dayTitle =
          dateKey === todayKey
            ? dict.today.upcoming.today
            : dateKey === tomorrowKey
              ? dict.today.upcoming.tomorrow
              : formatInTimeZone(group[0].start, UPCOMING_TIME_ZONE, "EEEE", {
                  locale: getLocale(language),
                });
        return (
          <section key={dateKey} className="min-w-0">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-medium">{dayTitle}</h3>
              <span className="text-[11px] text-muted-foreground">
                {formatInTimeZone(group[0].start, UPCOMING_TIME_ZONE, "MM/dd")}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              {group.map((event) => (
                <EventRow key={event.id} event={event} compact={compact} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
};

export default UpcomingEventList;
