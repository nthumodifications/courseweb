import { useGoogleWindow } from "./useGoogleCalendar";
import { useMemo, useState } from "react";
import { useOnlineManager } from "./online";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Input,
  Button,
} from "@courseweb/ui";
import { Search } from "lucide-react";
import client from "@/config/api";
import {
  getTaipeiDateKey,
  getTaipeiAcademicCalendarQuery,
  formatTaipei,
  startOfTaipeiDay,
  endOfTaipeiDay,
} from "@/helpers/dates";
import { useSettings } from "@/hooks/contexts/settings";
import useDictionary from "@/dictionaries/useDictionary";
import { useCalendar } from "./calendar_hook";
import { useExternalCalendars, useMyEvents } from "./useExternalCalendars";
import { toAcademicCalendarEvents } from "./academicCalendarEvents";
import { matchesEvent } from "./calendarLayout";
import type {
  CalendarEventInternal,
  DisplayCalendarEvent,
} from "./calendar.types";
import { eventsToDisplay } from "./calendar_utils";
import { EventPopover } from "./EventPopover";
import type { EventData } from "@/types/calendar_event";

export function useCalendarRange(dates: Date[]) {
  const { events: local, replicationStatus, google } = useCalendar();
  const clientCache = useQueryClient();
  const [mine] = useMyEvents();
  const { showAcademicCalendar } = useSettings();
  const dict = useDictionary();
  const first = dates[0],
    last = dates.at(-1)!;
  const live = useGoogleWindow(google, first, last);
  const feeds = useExternalCalendars(first, last);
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
    );
  const school = useMemo(
    () => (showAcademicCalendar ? convertSchool(academic.data ?? []) : []),
    [academic.data, showAcademicCalendar, dict],
  );
  const events = useMemo(
    () => [
      ...(mine ? local : local.filter((e) => e.courseId)),
      ...school,
      ...feeds.events,
      ...live.events,
    ],
    [mine, local, school, feeds.events, live.events],
  );
  const sources: CalendarSource[] = feeds.results.flatMap((result, i) =>
    feeds.calendars[i].hidden
      ? []
      : [{ name: feeds.calendars[i].name, result }],
  );
  sources.push(...live.sources);
  if (showAcademicCalendar)
    sources.push({ name: dict.calendar.school, result: academic });
  if (mine)
    sources.push({
      name: dict.today.upcoming.source.calendar,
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
  return { events, sources, searchEvents };
}
type CalendarSource = {
  name: string;
  result: { isError: boolean; isLoading: boolean };
};
export function SourceStatus({ sources }: { sources: CalendarSource[] }) {
  const t = useDictionary().calendar;
  const online = useOnlineManager();
  if (!online)
    return (
      <span role="status" className="text-xs text-muted-foreground">
        {t.offline}
      </span>
    );
  return (
    <>
      {sources.map(({ name, result }, i) =>
        result.isError ? (
          <span role="status" key={i} className="text-xs text-destructive">
            {name} · {t.failed}
          </span>
        ) : result.isLoading ? (
          <span
            key={i}
            aria-label={name}
            aria-busy
            className="block h-5 w-20 max-w-full animate-pulse rounded bg-muted"
          />
        ) : null,
      )}
    </>
  );
}
export function EventSearch({
  events,
  jump,
}: {
  events: () => CalendarEventInternal[];
  jump: (date: Date) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const t = useDictionary().calendar;
  const searchable = useMemo(() => (open ? events() : []), [open, events]);
  const results = useMemo(
    () =>
      query.trim()
        ? searchable
            .filter((e) => matchesEvent(e, query))
            .sort((a, b) => +a.start - +b.start)
            .slice(0, 60)
        : [],
    [query, searchable],
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t.search}
          className="gap-2 text-muted-foreground"
        >
          <Search className="size-4" />
          <span className="hidden md:inline">{t.search}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="space-y-2 p-2">
        <Input
          autoFocus
          aria-label={t.search}
          placeholder={t.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="max-h-[45dvh] overflow-auto">
          {query.trim() && !results.length && (
            <p className="p-2 text-sm text-muted-foreground">{t.empty}</p>
          )}
          {results.map((e) => (
            <button
              key={e.id}
              className="block w-full truncate rounded p-2 text-left text-sm hover:bg-muted"
              onClick={() => {
                setOpen(false);
                jump(e.start);
              }}
            >
              {e.title}
              <span className="block truncate text-xs text-muted-foreground">
                {formatTaipei(e.start, "yyyy/MM/dd")} {e.location}
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
export function EventOverflow({
  events,
  count = events.length,
  compact,
}: {
  events: DisplayCalendarEvent[];
  count?: number;
  compact?: boolean;
}) {
  const t = useDictionary().calendar;
  return (
    <Popover>
      <PopoverTrigger
        className="relative z-10 rounded bg-background px-1 text-xs font-medium text-primary hover:bg-muted"
        aria-label={"+" + count + " " + t.more}
      >
        +{count}
        {!compact && <span className="hidden md:inline"> {t.more}</span>}
      </PopoverTrigger>
      <PopoverContent
        collisionPadding={12}
        className="max-h-[min(55dvh,var(--radix-popover-content-available-height))] overflow-auto p-2"
      >
        {events.map((e) => (
          <EventPopover key={e.id + +e.displayStart} event={e}>
            <button className="block w-full rounded p-2 text-left text-sm hover:bg-muted">
              <span
                className="mr-2 inline-block size-2 rounded-full"
                style={{ backgroundColor: e.color }}
              />
              {e.allDay
                ? t.form.all_day
                : formatTaipei(e.displayStart, "HH:mm")}{" "}
              {e.title}
            </button>
          </EventPopover>
        ))}
      </PopoverContent>
    </Popover>
  );
}
export const timedForDay = (events: CalendarEventInternal[], day: Date) =>
  eventsToDisplay(
    events.filter((e) => !e.allDay),
    startOfTaipeiDay(day),
    endOfTaipeiDay(day),
  );
export const eventTint = (color: string) => ({
  borderInlineStart: "3px solid " + color,
  backgroundColor:
    "color-mix(in srgb, " + color + " 18%, hsl(var(--background)))",
});
