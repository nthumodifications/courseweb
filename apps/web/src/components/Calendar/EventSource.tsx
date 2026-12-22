import useDictionary from "@/dictionaries/useDictionary";
import type { CalendarEventInternal } from "./calendar.types";
export function EventSource({ event }: { event: CalendarEventInternal }) {
  const d = useDictionary();
  const name =
    event.external?.name ??
    (event.isTa
      ? "TA"
      : d.calendar.eco[
          event.sourceId ?? (event.courseId ? "timetable" : "mine")
        ]);
  return (
    <span
      title={name}
      className="inline-block max-w-full truncate align-middle text-[10px] font-medium leading-4 text-muted-foreground"
    >
      {name}
    </span>
  );
}
