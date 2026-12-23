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
export const MONTH_DATE_HEIGHT = 28;
export const MONTH_SLOT_HEIGHT = 22;
export const MIN_MONTH_SLOTS = 2;
/** How many event lines fit under the date in a month row of this height. */
export const monthCapacity = (rowHeight: number) =>
  Math.max(
    MIN_MONTH_SLOTS,
    Math.floor((rowHeight - MONTH_DATE_HEIGHT) / MONTH_SLOT_HEIGHT),
  );
/** Lines all-day bars may use; one is kept for "+N" only if a day overflows. */
export const monthBarLimit = (
  days: { lanes: number; timed: number }[],
  capacity: number,
) =>
  days.some(({ lanes, timed }) => lanes + timed > capacity)
    ? capacity - 1
    : capacity;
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

const stackStep = 0.22;
const nearStart = 30 * 60000;
type Interval = Pick<DisplayCalendarEvent, "displayStart" | "displayEnd">;
type Band<T extends Interval> = {
  depth: number;
  columns: T[][];
};
const overlaps = (a: Interval, b: Interval) =>
  a.displayStart < b.displayEnd && b.displayStart < a.displayEnd;

function placeBand<T extends Interval>({ depth, columns }: Band<T>) {
  const inset = depth * stackStep;
  const unit = (1 - inset) / columns.length;
  return columns.flatMap((lane, column) =>
    lane.map((event) => {
      let right = column + 1;
      while (
        right < columns.length &&
        !columns[right].some((other) => overlaps(event, other))
      )
        right++;
      return {
        event,
        left: inset + column * unit,
        width: (right - column) * unit,
      };
    }),
  );
}

function layoutCluster<T extends Interval>(cluster: T[], limit: number) {
  const bands: Band<T>[] = [];
  const hidden: T[] = [];
  let active: { event: T; band: Band<T> }[] = [];
  for (const event of cluster) {
    active = active.filter((a) => a.event.displayEnd > event.displayStart);
    const previous = active.at(-1);
    let band =
      previous &&
      +event.displayStart - +previous.event.displayStart <= nearStart
        ? previous.band
        : undefined;
    // Count live layers, not the previous rectangle's offset. An expired
    // ancestor in an overlap chain must not push later events farther right.
    const depth = band?.depth ?? new Set(active.map((a) => a.band)).size;
    // A stack only consumes its inset. Reserve a full readable slot
    // for each simultaneous column in the remaining width.
    const capacity = Math.floor(limit * (1 - depth * stackStep));
    if (depth > 3 || active.filter((a) => a.band === band).length >= capacity) {
      hidden.push(event);
      continue;
    }
    if (!band) {
      band = { depth, columns: [] };
      bands.push(band);
    }
    let lane = band.columns.find(
      (c) => c.at(-1)!.displayEnd <= event.displayStart,
    );
    if (!lane) {
      lane = [];
      band.columns.push(lane);
    }
    lane.push(event);
    active.push({ event, band });
  }
  const items = bands.flatMap((band) => placeBand<T>(band));
  const order = new Map(cluster.map((e, i) => [e, i]));
  items.sort((a, b) => order.get(a.event)! - order.get(b.event)!);
  return { items, hidden };
}

export function timedGroups<T extends Interval>(items: T[], limit: number) {
  const clusters: T[][] = [];
  let end = -Infinity;
  for (const event of [...items].sort(
    (a, b) =>
      +a.displayStart - +b.displayStart || +b.displayEnd - +a.displayEnd,
  )) {
    if (+event.displayStart >= end) clusters.push([]);
    clusters.at(-1)!.push(event);
    end = Math.max(end, +event.displayEnd);
  }
  return clusters.map((cluster) => layoutCluster(cluster, limit));
}
