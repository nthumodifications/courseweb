import type { CalendarEvent, RepeatDefinition } from "./calendar.types";
export type Subscription = {
  id: string;
  name: string;
  url: string;
  color: string;
  hidden: boolean;
  today: boolean;
  revision?: string;
};

export function normalizeLink(input: string) {
  try {
    const link = new URL(input.trim().replace(/^webcal:\/\//i, "https://"));
    if (
      link.protocol !== "https:" ||
      link.port ||
      link.username ||
      link.password ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*$/.test(link.hostname) ||
      /\.(localhost|local|internal|lan|home|onion)$/.test(link.hostname)
    )
      return "";
    link.hash = "";
    return link.href;
  } catch {
    return "";
  }
}

export function normalizeSubscriptions(value: unknown): Subscription[] {
  const result: Subscription[] = [];
  if (Array.isArray(value))
    for (const entry of value) {
      if (
        !entry ||
        typeof entry.id !== "string" ||
        !entry.id ||
        typeof entry.name !== "string" ||
        !entry.name.trim() ||
        typeof entry.color !== "string" ||
        !/^#[\da-f]{6}$/i.test(entry.color) ||
        typeof entry.url !== "string"
      )
        continue;
      const url = normalizeLink(entry.url);
      if (
        url &&
        !result.some((item) => item.id === entry.id || item.url === url)
      )
        result.push({
          id: entry.id,
          name: entry.name.trim(),
          url,
          color: entry.color,
          hidden: entry.hidden === true,
          today: entry.today !== false,
          revision:
            typeof entry.revision === "string" ? entry.revision : undefined,
        });
    }
  return result;
}

export function editSubscription(
  item: Subscription,
  changes: Partial<Omit<Subscription, "id">>,
) {
  return {
    ...item,
    ...changes,
    ...(changes.url && changes.url !== item.url
      ? { revision: crypto.randomUUID() }
      : {}),
  };
}

export const visibleFeed = (calendar: Subscription, today: boolean) =>
  !calendar.hidden && (!today || calendar.today);

export const refreshInterval = 15 * 60000;
export function freshness(updated: number, failed: boolean, now: number) {
  if (!updated) return;
  const minutes = Math.max(0, Math.floor((now - updated) / 60000));
  return { stale: failed || now - updated > refreshInterval, minutes };
}

export function errorKey(error: unknown) {
  const reason = error instanceof Error ? error.message : "";
  switch (reason) {
    case "invalid_url":
      return "invalid";
    case "not_found":
    case "forbidden":
      return "expired";
    case "not_calendar":
    case "too_large":
    case "timeout":
      return reason;
    default:
      return "unavailable";
  }
}

export type Feed = {
  name: string;
  expanded?: boolean;
  events: {
    uid: string;
    start: string;
    end: string;
    title: string;
    allDay: boolean;
    location?: string;
    description?: string;
    url?: string;
    repeat?: RepeatDefinition;
  }[];
};

export function eventFields(
  item: Feed["events"][number],
  tag: string,
  color: string,
) {
  return {
    title: item.title || tag,
    tag,
    color,
    location: item.location ?? "",
    details: item.description ?? "",
    start: new Date(item.start),
    end: new Date(Date.parse(item.end) - (item.allDay ? 1 : 0)),
    allDay: item.allDay,
    repeat: item.repeat ?? null,
  };
}

export function importedEvents(
  feed: Feed,
  file: string,
  color: string,
): CalendarEvent[] {
  return feed.events.map((item) => ({
    ...eventFields(item, file, color),
    id: crypto.randomUUID(),
  }));
}
