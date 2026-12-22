import type { CalendarEvent, DisplayCalendarEvent } from "./calendar.types";
export const nextHalfHour = (now: Date) =>
  new Date((Math.floor(+now / 1800000) + 1) * 1800000);
export const snapMinutes = (minutes: number) => Math.round(minutes / 15) * 15;
export const canEdit = (event: CalendarEvent) =>
  !event.readonly && !event.courseId;
export const matchesEvent = (
  event: Pick<CalendarEvent, "title" | "location">,
  query: string,
) =>
  [event.title, event.location].some((value) =>
    value?.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
export function shortcutAllowed(e: KeyboardEvent) {
  return (
    !e.defaultPrevented &&
    !e.isComposing &&
    !e.altKey &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !(e.target as HTMLElement)?.closest?.(
      "input,textarea,select,[contenteditable=true],[role=dialog],[role=menu],[role=tablist],[role=combobox]",
    )
  );
}
export function monthSlots(
  count: number,
  lanes: number,
  capacity: number,
  hiddenBars = 0,
) {
  const available = Math.max(0, capacity - lanes);
  const visible =
    count > available || hiddenBars ? Math.max(0, available - 1) : count;
  return { visible, more: count - visible + hiddenBars };
}
// A connected group shares a column count, even when its peak occurs midway through.
export function timedGroups(items: DisplayCalendarEvent[], limit: number) {
  const groups: {
    end: number;
    ends: number[];
    items: { event: DisplayCalendarEvent; column: number }[];
  }[] = [];
  for (const event of [...items].sort(
    (a, b) => +a.displayStart - +b.displayStart,
  )) {
    let group = groups.at(-1);
    if (!group || group.end <= +event.displayStart) {
      group = { end: 0, ends: [], items: [] };
      groups.push(group);
    }
    let column = group.ends.findIndex((end) => end <= +event.displayStart);
    if (column < 0) column = group.ends.length;
    group.ends[column] = +event.displayEnd;
    group.end = Math.max(group.end, +event.displayEnd);
    group.items.push({ event, column });
  }
  return groups.map(({ items, ends }) => ({
    items: items.filter((i) => i.column < limit),
    columns: Math.min(ends.length, limit),
    hidden: items.filter((i) => i.column >= limit).map((i) => i.event),
  }));
}
