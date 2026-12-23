import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@courseweb/ui";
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
import {
  MIN_MONTH_SLOTS,
  MONTH_DATE_HEIGHT,
  MONTH_SLOT_HEIGHT,
  monthBarLimit,
  monthCapacity,
  monthSlots,
} from "./calendarLayout";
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
  const rows = displayMonth.length / 7;
  const container = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const [capacity, setCapacity] = useState(3);
  useLayoutEffect(() => {
    // Measure the space rows share, not a row: rows grow with their content.
    const element = container.current;
    if (!element) return;
    const measure = () =>
      setCapacity(
        monthCapacity(
          (element.clientHeight - (header.current?.offsetHeight ?? 0)) / rows,
        ),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [rows]);
  const weeks = useMemo(
    () =>
      Array.from({ length: displayMonth.length / 7 }, (_, i) => {
        const days = displayMonth.slice(i * 7, i * 7 + 7);
        const bars = allDayLayout(events, days);
        return {
          days,
          cells: days.map((day, column) => {
            const spans = bars.filter(
              (b) =>
                b.gridColumnStart <= column + 1 &&
                b.gridColumnStart + b.span > column + 1,
            );
            return {
              day,
              spans,
              lanes: Math.max(0, ...spans.map((b) => b.gridRowStart)),
              timed: timedForDay(events, day).sort(
                (a, b) => +a.displayStart - +b.displayStart,
              ),
            };
          }),
          bars,
        };
      }),
    [displayMonth, events],
  );
  return (
    <div ref={container} className="flex h-full flex-col overflow-y-auto">
      <div
        ref={header}
        className="grid grid-cols-7 py-2 text-center text-xs font-medium text-muted-foreground"
      >
        {displayMonth.slice(0, 7).map((day) => (
          <span key={+day}>{label(day)}</span>
        ))}
      </div>
      {weeks.map(({ days, bars, cells }) => {
        const barLimit = monthBarLimit(
          cells.map((c) => ({ lanes: c.lanes, timed: c.timed.length })),
          capacity,
        );
        return (
          <div
            key={+days[0]}
            className="relative grid flex-1 grid-cols-7 border-t"
            style={{
              minHeight:
                MONTH_DATE_HEIGHT + MIN_MONTH_SLOTS * MONTH_SLOT_HEIGHT + 4,
            }}
          >
            {cells.map(({ day, spans, timed, ...cell }, i) => {
              const lanes = Math.min(barLimit, cell.lanes);
              const { visible, more } = monthSlots(
                timed.length,
                lanes,
                capacity,
                spans.filter((b) => b.gridRowStart > barLimit).length,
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
                    aria-label={t.accessibility.open_day.replace(
                      "{date}",
                      date,
                    )}
                    onClick={() => onChangeView("day", day)}
                  >
                    {label(day, "d")}
                  </button>
                  <div
                    className="flex flex-col items-start gap-0.5"
                    style={{ marginTop: lanes * MONTH_SLOT_HEIGHT }}
                  >
                    {timed.slice(0, visible).map((e) => (
                      <GridStrip
                        key={e.id}
                        event={e}
                        cancelled={special(e)?.type === "no_class"}
                      />
                    ))}
                    {more > 0 && (
                      <EventOverflow
                        count={more}
                        events={[...spans, ...timed]}
                      />
                    )}
                  </div>
                </div>
              );
            })}
            <Spans
              bars={bars}
              columns={7}
              limit={barLimit}
              top={MONTH_DATE_HEIGHT}
            />
          </div>
        );
      })}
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
