import {
  differenceInTaipeiCalendarDays,
  endOfTaipeiDay,
  startOfTaipeiDay,
} from "@/helpers/dates";
import type { CalendarEventInternal } from "./calendar.types";
import { eventsToDisplay } from "./calendar_utils";

// Pack clipped spans into lanes, keeping the original occurrence for details.
export function allDayLayout(events: CalendarEventInternal[], week: Date[]) {
  const first = startOfTaipeiDay(week[0]);
  const ends: number[] = [];
  return eventsToDisplay(
    events.filter((e) => e.allDay),
    first,
    endOfTaipeiDay(week.at(-1)!),
  )
    .sort(
      (a, b) =>
        +a.displayStart - +b.displayStart || +b.displayEnd - +a.displayEnd,
    )
    .map((event) => {
      const left = Math.max(
        0,
        differenceInTaipeiCalendarDays(event.displayStart, first),
      );
      const right = Math.min(
        week.length - 1,
        differenceInTaipeiCalendarDays(event.displayEnd, first),
      );
      let lane = ends.findIndex((end) => end < left);
      if (lane < 0) lane = ends.length;
      ends[lane] = right;
      return {
        ...event,
        gridColumnStart: left + 1,
        span: right - left + 1,
        gridRowStart: lane + 1,
      };
    });
}
