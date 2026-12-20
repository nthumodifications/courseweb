import { scheduleTimeSlots } from "@courseweb/shared";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { TAIPEI_TIME_ZONE } from "@/helpers/dates";
import { splitPeriods, type TaSlots } from "@/helpers/taSlots";
import { isTaCourse } from "@/helpers/timetableVisibility";
import type { CalendarEventInternal } from "./calendar.types";

// Split only the display copy. Recurrence, exclusions and sync identity stay on the original.
export function displayTaEvent(
  event: CalendarEventInternal,
  prefs: { taCourses: Record<string, true>; taSlots: TaSlots },
): CalendarEventInternal[] {
  const id = event.courseId;
  if (!id || !isTaCourse(id, prefs) || event.allDay) return [event];
  const selected = prefs.taSlots[id];
  if (!selected?.length) return [{ ...event, isTa: true }];
  const [date, weekday, clock] = formatInTimeZone(
    event.start,
    TAIPEI_TIME_ZONE,
    "yyyy-MM-dd i HH:mm",
  ).split(" ");
  const endClock = formatInTimeZone(event.end, TAIPEI_TIME_ZONE, "HH:mm");
  const first = scheduleTimeSlots.findIndex((slot) => slot.start === clock);
  const last = scheduleTimeSlots.findIndex((slot) => slot.end === endClock);
  if (first < 0 || last < first) return [event];
  const at = (time: string) =>
    fromZonedTime(date + "T" + time, TAIPEI_TIME_ZONE);
  return splitPeriods(Number(weekday) - 1, first, last, selected).map(
    ({ startTime, endTime, isTa }) => ({
      ...event,
      isTa,
      id: startTime === first ? event.id : event.id + "-period-" + startTime,
      start: at(scheduleTimeSlots[startTime]!.start),
      end: at(scheduleTimeSlots[endTime]!.end),
    }),
  );
}
