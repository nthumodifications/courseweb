import { fromZonedTime } from "date-fns-tz";
import { TAIPEI_TIME_ZONE } from "./dates";
import type { CustomTimetableItem } from "@/types/timetable";
import type { CalendarEventInternal } from "@/components/Calendar/calendar.types";

export function datedEvents(
  items: CustomTimetableItem[],
): CalendarEventInternal[] {
  return items.flatMap((item) =>
    item.date
      ? item.slots.map((slot, index) => {
          const instant = (clock: string) =>
            fromZonedTime(item.date + "T" + clock + ":00", TAIPEI_TIME_ZONE);
          const end = instant(slot.end);
          return {
            id: item.id + "-" + index,
            title: item.title,
            location: item.venue,
            details: item.note,
            start: instant(slot.start),
            end,
            actualEnd: end,
            allDay: false,
            repeat: null,
            readonly: true,
            color: item.color,
            tag: "timetable",
          };
        })
      : [],
  );
}
const utc = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
const escapeText = (text: string) =>
  text.replace(/[\\,;]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");
// RFC 5545 counts octets, including the space starting a continuation.
function foldCalendarLine(line: string) {
  const encoder = new TextEncoder();
  let bytes = 0;
  let folded = "";
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      folded += "\r\n ";
      bytes = 1;
    }
    folded += character;
    bytes += size;
  }
  return folded;
}
export function appendDatedItems(
  calendar: string,
  items: CustomTimetableItem[],
) {
  const lines = datedEvents(items).flatMap((event) => [
    "BEGIN:VEVENT",
    "UID:" + escapeText(event.id) + "@nthumods.com",
    "DTSTAMP:" + utc(new Date()),
    "DTSTART:" + utc(event.start),
    "DTEND:" + utc(event.end),
    "SUMMARY:" + escapeText(event.title),
    "LOCATION:" + escapeText(event.location ?? ""),
    "DESCRIPTION:" + escapeText(event.details ?? ""),
    "END:VEVENT",
  ]);
  return calendar.replace(/END:VCALENDAR\s*$/, () =>
    [...lines.map(foldCalendarLine), "END:VCALENDAR", ""].join("\r\n"),
  );
}
