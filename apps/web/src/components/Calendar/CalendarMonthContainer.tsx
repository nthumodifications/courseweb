import { useMemo, useState } from "react";
import { cn } from "@courseweb/ui";
import { useMediaQuery } from "usehooks-ts";
import {
  startOfTaipeiDay,
  endOfTaipeiDay,
  isTaipeiToday,
  isSameTaipeiMonth,
} from "@/helpers/dates";
import useDictionary from "@/dictionaries/useDictionary";
import { useCalendar } from "./calendar_hook";
import { AddEventButton } from "./AddEventButton";
import { allDayLayout } from "./allDayLayout";
import { monthSlots } from "./calendarLayout";
import { GridStrip, Spans, useGridLabels } from "./GridEvents";
import { EventOverflow, timedForDay } from "./CalendarRange";
import type { CalendarEventInternal } from "./calendar.types";

export function CalendarMonthContainer({
  displayMonth,
  events,
  onChangeView,
}: {
  displayMonth: Date[];
  events: CalendarEventInternal[];
  onChangeView: (view: "day", day: Date) => void;
}) {
  const { label, special } = useGridLabels();
  const { addEvent } = useCalendar();
  const [selected, select] = useState<Date>();
  const t = useDictionary().calendar;
  const small = useMediaQuery("(max-height: 780px), (max-width: 767px)");
  const capacity = small || displayMonth.length > 35 ? 2 : 3;
  const weeks = useMemo(
    () =>
      Array.from({ length: displayMonth.length / 7 }, (_, i) => {
        const days = displayMonth.slice(i * 7, i * 7 + 7);
        return {
          days,
          bars: allDayLayout(events, days),
          timed: days.map((day) =>
            timedForDay(events, day).sort(
              (a, b) => +a.displayStart - +b.displayStart,
            ),
          ),
        };
      }),
    [displayMonth, events],
  );
  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="grid grid-cols-7 py-2 text-center text-xs font-medium text-muted-foreground">
        {displayMonth.slice(0, 7).map((day) => (
          <span key={+day}>{label(day)}</span>
        ))}
      </div>
      {weeks.map(({ days, bars, timed }) => (
        <div
          key={+days[0]}
          className="relative grid flex-1 grid-cols-7 border-t"
          style={{ minHeight: 32 + capacity * 22 }}
        >
          {days.map((day, i) => {
            const spans = bars.filter(
              (b) =>
                b.gridColumnStart <= i + 1 &&
                b.gridColumnStart + b.span > i + 1,
            );
            const lanes = Math.min(
              capacity - 1,
              Math.max(0, ...spans.map((b) => b.gridRowStart)),
            );
            const { visible, more } = monthSlots(
              timed[i].length,
              lanes,
              capacity,
              spans.filter((b) => b.gridRowStart >= capacity).length,
            );
            const date = label(day, "PPP");
            return (
              <div
                key={+day}
                className={cn(
                  "relative min-w-0 border-l last-of-type:border-r",
                  (i === 0 || i === 6) && "bg-muted/40",
                  !isSameTaipeiMonth(day, displayMonth[15]) &&
                    "bg-muted/70 text-muted-foreground",
                )}
              >
                <button
                  className="absolute inset-0 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  aria-label={t.accessibility.create_event_on_date.replace(
                    "{date}",
                    date,
                  )}
                  onClick={() => select(day)}
                />
                <button
                  className={cn(
                    "relative m-0.5 size-6 rounded-full text-sm hover:bg-muted",
                    isTaipeiToday(day) &&
                      "bg-primary font-medium text-primary-foreground hover:bg-primary",
                  )}
                  aria-label={t.accessibility.open_day.replace("{date}", date)}
                  onClick={() => onChangeView("day", day)}
                >
                  {label(day, "d")}
                </button>
                <div
                  className="flex flex-col items-start gap-0.5"
                  style={{ marginTop: lanes * 22 }}
                >
                  {timed[i].slice(0, visible).map((e) => (
                    <GridStrip
                      key={e.id}
                      event={e}
                      cancelled={special(e)?.type === "no_class"}
                    />
                  ))}
                  {more > 0 && (
                    <EventOverflow
                      count={more}
                      events={[...spans, ...timed[i]]}
                    />
                  )}
                </div>
              </div>
            );
          })}
          <Spans bars={bars} columns={7} limit={capacity - 1} top={28} />
        </div>
      ))}
      {selected && (
        <AddEventButton
          openDialog
          defaultEvent={{
            allDay: true,
            start: startOfTaipeiDay(selected),
            end: endOfTaipeiDay(selected),
          }}
          onOpenChange={() => select(undefined)}
          onEventAdded={addEvent}
        />
      )}
    </div>
  );
}
