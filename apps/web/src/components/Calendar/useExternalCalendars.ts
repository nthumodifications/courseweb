import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import useSyncedStorage from "@/hooks/useSyncedStorage";
import { startOfTaipeiDay, addTaipeiDays } from "@/helpers/dates";
import { normalizeSubscriptions, type Subscription } from "./externalCalendars";
import type { CalendarEventInternal } from "./calendar.types";

type Feed = {
  name: string;
  events: {
    uid: string;
    start: string;
    end: string;
    title: string;
    allDay: boolean;
    location?: string;
  }[];
};
export async function loadFeed(
  url: string,
  signal: AbortSignal,
  from?: string,
  to?: string,
): Promise<Feed> {
  const endpoint = new URL(
    import.meta.env.VITE_COURSEWEB_API_URL.replace(/\/$/, "") +
      "/calendar/external",
    location.origin,
  );
  endpoint.search = new URLSearchParams({
    url,
    ...(from && to ? { from, to } : {}),
  }).toString();
  const response = await fetch(endpoint, {
    signal,
    cache: "no-store",
    credentials: "omit",
  });
  if (!response.ok) throw Error();
  const feed = (await response.json()) as Partial<Feed> | null;
  if (!feed || !Array.isArray(feed.events)) throw Error();
  return { name: feed.name ?? "", events: feed.events };
}

const empty: Subscription[] = [];
export function useExternalCalendars(first: Date, last = first) {
  const [raw, save] = useSyncedStorage("external_calendars", empty);
  const calendars = useMemo(() => normalizeSubscriptions(raw), [raw]);
  const from = startOfTaipeiDay(first).toISOString();
  const to = addTaipeiDays(startOfTaipeiDay(last), 1).toISOString();
  const results = useQueries({
    queries: calendars.map((calendar) => ({
      queryKey: ["external-calendar", calendar.id, from, to],
      enabled: !calendar.hidden,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        loadFeed(calendar.url, signal, from, to),
      retry: false,
      refetchInterval: 900000,
      refetchOnMount: "always" as const,
      gcTime: 0,
    })),
  });
  const events = results.flatMap((result, index): CalendarEventInternal[] => {
    const calendar = calendars[index];
    if (calendar.hidden || !result.data) return [];
    return result.data.events.map((item) => {
      // The grid uses inclusive all-day ends, ICS uses exclusive ends.
      const end = new Date(Date.parse(item.end) - (item.allDay ? 1 : 0));
      return {
        id: `external-${calendar.id}-${item.uid}-${item.start}`,
        title: [item.title, calendar.name].filter(Boolean).join(" · "),
        location: item.location,
        start: new Date(item.start),
        end,
        actualEnd: end,
        allDay: item.allDay,
        readonly: true,
        color: calendar.color,
        tag: calendar.name,
        repeat: null,
      };
    });
  });
  return { calendars, save, events, results };
}

export function useEventsWithSubscriptions(
  local: CalendarEventInternal[],
  first: Date,
  last: Date,
) {
  const { events } = useExternalCalendars(first, last);
  return events.length ? [...local, ...events] : local;
}
