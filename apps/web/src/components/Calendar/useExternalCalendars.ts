import { useGoogleWindow } from "./useGoogleCalendar";
import { useCalendar } from "./calendar_hook";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useMemo, useCallback } from "react";
import { useLocalStorage } from "usehooks-ts";
import useSyncedStorage from "@/hooks/useSyncedStorage";
import {
  startOfTaipeiDay,
  addTaipeiDays,
  getTaipeiDateKey,
  fromTaipeiDateKey,
} from "@/helpers/dates";
import {
  normalizeSubscriptions,
  type Subscription,
  visibleFeed,
  refreshInterval,
  editSubscription,
  eventFields,
  type Feed,
} from "./externalCalendars";
import type { CalendarEventInternal } from "./calendar.types";

// Let React Query structurally share the result array across parent renders.
const stableResults = <T>(values: T[]) => values;
export async function loadFeed(
  source: string | File,
  signal?: AbortSignal,
  range?: { from: string; to: string },
  fresh = false,
): Promise<Feed> {
  const endpoint = new URL(
    import.meta.env.VITE_COURSEWEB_API_URL.replace(/\/$/, "") +
      "/calendar/external",
    location.origin,
  );
  if (typeof source === "string")
    endpoint.search = new URLSearchParams({
      url: source,
      ...range,
      ...(fresh ? { fresh: "1" } : {}),
    }).toString();
  const response = await fetch(endpoint, {
    signal,
    cache: "no-store",
    credentials: "omit",
    ...(typeof source === "string" ? {} : { method: "POST", body: source }),
  });
  const feed = (await response.json()) as Feed & { error?: string };
  if (!response.ok || !Array.isArray(feed?.events)) throw Error(feed?.error);
  return feed;
}

const empty: Subscription[] = [];
export const useMyEvents = () => useLocalStorage("calendar_show_mine", true);
export function useExternalCalendars(
  first = new Date(),
  last = first,
  today = false,
) {
  const client = useQueryClient();
  const [raw, save] = useSyncedStorage("external_calendars", empty);
  const calendars = useMemo(() => normalizeSubscriptions(raw), [raw]);
  // Share one snapshot across nearby views, including navigation while offline.
  const monthStart = (date: Date) =>
    fromTaipeiDateKey(getTaipeiDateKey(date).slice(0, 8) + "01");
  const current = monthStart(new Date());
  const anchor =
    first >= addTaipeiDays(current, -175) && last < addTaipeiDays(current, 220)
      ? current
      : monthStart(first);
  const range = {
    from: startOfTaipeiDay(addTaipeiDays(anchor, -175)).toISOString(),
    to: addTaipeiDays(anchor, 220).toISOString(),
  };
  const queries = calendars.map((calendar) => ({
    queryKey: [
      "external-calendar",
      calendar.id,
      calendar.revision ?? null,
      anchor === current ? "current" : range.from,
    ],
    enabled: visibleFeed(calendar, today),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      loadFeed(calendar.url, signal, range),
    retry: false,
    refetchInterval: refreshInterval,
    staleTime: refreshInterval,
    // Hydration marks cached data successful even when its last refresh failed.
    refetchOnMount: (query: { state: { error: unknown } }) =>
      query.state.error != null ? ("always" as const) : true,
    gcTime: 7 * 86400000,
  }));
  const results = useQueries({ queries, combine: stableResults });
  async function refresh(i: number) {
    const { queryKey } = queries[i];
    await client.cancelQueries({ queryKey });
    await client
      .fetchQuery({
        ...queries[i],
        staleTime: 0,
        retry: false,
        queryFn: ({ signal }) =>
          loadFeed(calendars[i].url, signal, range, true),
      })
      .catch(() => {});
  }
  function update(item: Subscription, changes?: Partial<Subscription>) {
    if (!changes || (changes.url && changes.url !== item.url))
      client.removeQueries({ queryKey: ["external-calendar", item.id] });
    const next = changes && editSubscription(item, changes);
    save((prev) =>
      normalizeSubscriptions(prev).flatMap((c) =>
        c.id !== item.id ? [c] : next ? [next] : [],
      ),
    );
  }
  const min = +startOfTaipeiDay(first),
    max = +addTaipeiDays(startOfTaipeiDay(last), 1);
  const collect = useCallback(
    (all: boolean) =>
      results.flatMap((result, i): CalendarEventInternal[] => {
        const calendar = calendars[i];
        if (!visibleFeed(calendar, today) || !result.data) return [];
        return result.data.events
          .filter(
            (item) =>
              all ||
              (Date.parse(item.end) > min && Date.parse(item.start) < max),
          )
          .map((item) => {
            const fields = eventFields(item, calendar.name, calendar.color);
            return {
              ...fields,
              id: `external-${calendar.id}-${item.uid}-${item.start}`,
              actualEnd: fields.end,
              readonly: true,
              external: { name: calendar.name, url: item.url },
            };
          });
      }),
    [results, calendars, today, min, max],
  );
  const events = useMemo(() => collect(false), [collect]);
  return {
    calendars,
    save,
    events,
    results,
    refresh,
    update,
    allEvents: () => collect(true),
  };
}
export function useEventsWithSubscriptions(
  local: CalendarEventInternal[],
  first: Date,
  last: Date,
  today = false,
) {
  const [mine] = useMyEvents();
  const { events, results } = useExternalCalendars(first, last, today);
  const live = useGoogleWindow(useCalendar().google, first, last, today);
  const combined = useMemo(() => {
    const own = mine ? local : local.filter((event) => event.courseId);
    return events.length || live.events.length
      ? [...own, ...events, ...live.events]
      : own;
  }, [events, local, mine, live.events]);
  return {
    combined,
    loading:
      live.sources.some((s) => s.result.isLoading) ||
      results.some((r) => r.isLoading),
    failed:
      live.sources.some((s) => s.result.isError) ||
      results.some((r) => r.isError && r.fetchStatus !== "paused"),
  };
}
