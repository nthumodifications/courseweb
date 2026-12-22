import { useQuery } from "@tanstack/react-query";
import { getAllBusData } from "@/libs/bus";
import {
  findCampusTransfers,
  getVenueCampus,
} from "@/helpers/campusBusSuggestion";
import { startOfTaipeiDay } from "@/helpers/dates";
import { TransferMessage } from "../Today/CampusBusSuggestion";
import useUpcomingEvents from "@/hooks/useUpcomingEvents";
import useTime from "@/hooks/useTime";
import type { CalendarEventInternal } from "./calendar.types";

// Mounted only while the details popover is open.
export function EventTransfer({
  event,
  start,
  end,
}: {
  event: CalendarEventInternal;
  start: Date;
  end: Date;
}) {
  const now = useTime(60000);
  const day = startOfTaipeiDay(start);
  const { events } = useUpcomingEvents({
    start: day,
    windowDays: 1,
    includePast: true,
    calendarPage: true,
  });
  const next = events.find(
    (e) => !e.allDay && e.start >= end && e.courseDate?.type !== "no_class",
  );
  const campus = getVenueCampus(next?.location);
  const { data } = useQuery({
    queryKey: ["all_bus_data"],
    queryFn: getAllBusData,
    staleTime: 300000,
    enabled: !!campus && campus !== getVenueCampus(event.location),
  });
  if (!next || !data || next.start <= now) return null;
  const [transfer] = findCampusTransfers(
    [
      { id: event.id, title: event.title, start, end, venue: event.location },
      { ...next, venue: next.location },
    ],
    data,
    now > day ? now : day,
  );
  return transfer ? (
    <p className="rounded-md bg-muted/70 p-2 text-sm">
      {next.title} · <TransferMessage transfer={transfer} />
    </p>
  ) : null;
}
