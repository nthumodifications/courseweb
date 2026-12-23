import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { TaBadge } from "../Timetable/TaBadge";
import { cn } from "@courseweb/ui";
import {
  formatTaipei,
  isTaipeiToday,
  startOfTaipeiDay,
  toTaipeiWallClock,
} from "@/helpers/dates";
import useDictionary from "@/dictionaries/useDictionary";
import { UpdateType, useCalendar } from "./calendar_hook";
import { AddEventButton } from "./AddEventButton";
import { allDayLayout } from "./allDayLayout";
import { canEdit, snapMinutes, timedGroups } from "./calendarLayout";
import { Spans, useGridLabels } from "./GridEvents";
import { EventOverflow, eventTint, timedForDay } from "./CalendarRange";
import { CurrentTimePointer } from "./CurrentTimePointer";
import { EventPopover } from "./EventPopover";
import { EventSource } from "./EventSource";
import type {
  CalendarEventInternal,
  DisplayCalendarEvent,
} from "./calendar.types";

type Range = { start: Date; end: Date };
type Drag = {
  x: number;
  y: number;
  day: number;
  minute: number;
  event?: DisplayCalendarEvent;
  resize: boolean;
};
const hours = Array.from({ length: 24 }, (_, i) => i);
const at = (day: Date, minutes: number) =>
  new Date(+startOfTaipeiDay(day) + minutes * 60000);

function horizontal({ left, width }: { left: number; width: number }) {
  return { left: left * 100 + "%", width: "calc(" + width * 100 + "% - 2px)" };
}

export function CalendarWeekContainer({
  displayWeek: days,
  events,
  overlayEvents = [],
  focusTime,
}: {
  displayWeek: Date[];
  events: CalendarEventInternal[];
  overlayEvents?: CalendarEventInternal[];
  focusTime?: Date;
}) {
  const {
    addEvent,
    updateEvent,
    persistedEvents,
    displayContainer,
    HOUR_HEIGHT: h,
  } = useCalendar();
  const { label, special } = useGridLabels();
  const t = useDictionary().calendar;
  const [expanded, expand] = useState(false);
  const [draft, setDraft] = useState<Range>();
  const [preview, setPreview] = useState<Range>();
  const [limit, setLimit] = useState(1);
  const drag = useRef<Drag>();
  const pressTimer = useRef<number>();
  const held = useRef(false);
  function clearPress() {
    window.clearTimeout(pressTimer.current);
    held.current = false;
  }
  const moved = useRef(false);
  const grid = useRef<HTMLDivElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const hourLabels = useRef<HTMLDivElement>(null);
  // A tap creates an hour. After a hold, keep the touch sequence for
  // range selection while ordinary vertical swipes scroll the schedule.
  useEffect(() => {
    const node = grid.current!;
    const onMove = (e: TouchEvent) => {
      if (held.current && e.cancelable) e.preventDefault();
    };
    node.addEventListener("touchmove", onMove, { passive: false });
    return () => {
      clearPress();
      node.removeEventListener("touchmove", onMove);
    };
  }, []);
  const count = days.length;
  const bars = useMemo(() => allDayLayout(events, days), [events, days]);
  const lanes = Math.max(0, ...bars.map((e) => e.gridRowStart));
  const rows = expanded ? lanes : Math.min(2, lanes);
  const layout = useMemo(
    () => days.map((day) => timedGroups(timedForDay(events, day), limit)),
    [events, days, limit],
  );
  // Keep the pointer-capturing button mounted while projecting the drop.
  function ghost(day: Date, index: number, range: Range) {
    const source = drag.current?.event;
    const peers = layout[index]
      .flatMap((group) => [
        ...group.items.map((item) => item.event),
        ...group.hidden,
      ])
      .filter(
        (e) =>
          !source ||
          e.id !== source.id ||
          e.occurrenceStart?.getTime() !== source.occurrenceStart?.getTime(),
      );
    const event = {
      displayStart: new Date(Math.max(+range.start, +startOfTaipeiDay(day))),
      displayEnd: new Date(Math.min(+range.end, +at(day, 1440))),
    };
    const group = timedGroups([...peers, event], limit).find(
      (g) => g.hidden.includes(event) || g.items.some((i) => i.event === event),
    )!;
    const slot =
      group.items.find((i) => i.event === event) ?? group.items.at(-1)!;
    return {
      ...position(day, event.displayStart, event.displayEnd),
      ...horizontal(slot),
    };
  }
  const overlays = useMemo(
    () => days.map((day) => timedForDay(overlayEvents, day)),
    [days, overlayEvents],
  );
  const anchor = +startOfTaipeiDay(days[0]);
  useLayoutEffect(() => {
    const node = grid.current!;
    const observer = new ResizeObserver(([entry]) =>
      setLimit(
        Math.max(
          1,
          Math.floor(entry.contentRect.width / count / (count === 1 ? 96 : 52)),
        ),
      ),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [count]);
  useLayoutEffect(() => {
    const el = displayContainer.current!;
    const today = days.findIndex((d) => isTaipeiToday(d));
    const scroller = scrollArea.current;
    if (scroller && today >= 0)
      scroller.scrollLeft =
        ((today + 0.5) * grid.current!.clientWidth) / count -
        scroller.clientWidth / 2 +
        48;
    const now = toTaipeiWallClock(focusTime ?? new Date());
    const hour = now.getHours() + now.getMinutes() / 60;
    const target =
      focusTime ||
      (days.some((d) => isTaipeiToday(d)) && hour >= 7 && hour < 22)
        ? hour
        : 8;
    el.scrollTop = target * h - el.clientHeight / 3;
  }, [anchor, count, h, focusTime]);
  function pointer(e: PointerEvent) {
    const rect = grid.current!.getBoundingClientRect();
    return {
      day: Math.max(
        0,
        Math.min(
          count - 1,
          Math.floor(((e.clientX - rect.left) * count) / rect.width),
        ),
      ),
      minute: Math.max(
        0,
        Math.min(1440, snapMinutes(((e.clientY - rect.top) * 60) / h)),
      ),
    };
  }
  function begin(e: PointerEvent, event?: DisplayCalendarEvent) {
    moved.current = false;
    if (e.button !== 0 || !e.isPrimary || (event && !canEdit(event))) return;
    const point = pointer(e);
    drag.current = {
      ...point,
      x: e.clientX,
      y: e.clientY,
      event,
      resize: (e.target as HTMLElement).hasAttribute("data-resize"),
    };
    if (e.pointerType === "touch" && !event) {
      clearPress();
      pressTimer.current = window.setTimeout(() => {
        held.current = true;
        const start = at(days[point.day], Math.min(point.minute, 1425));
        setPreview({ start, end: new Date(+start + 900000) });
      }, 350);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function range(e: PointerEvent, d: Drag) {
    const p = pointer(e);
    const origin = at(days[d.day], Math.min(1425, d.minute));
    const cursor = at(days[p.day], p.minute);
    if (!d.event)
      return +origin === +cursor
        ? { start: origin, end: new Date(+origin + 3600000) }
        : {
            start: new Date(Math.min(+origin, +cursor)),
            end: new Date(Math.max(+origin, +cursor)),
          };
    const event = d.event;
    const start = event.occurrenceStart ?? event.displayStart;
    if (d.resize)
      return { start, end: new Date(Math.max(+start + 900000, +cursor)) };
    const next = new Date(
      snapMinutes((+start + +cursor - +origin) / 60000) * 60000,
    );
    return { start: next, end: new Date(+next + (+event.end - +event.start)) };
  }
  function finish(e: PointerEvent) {
    const d = drag.current;
    clearPress();
    drag.current = undefined;
    setPreview(undefined);
    if (!d) return;
    const next = range(e, d);
    if (!d.event) {
      setDraft(next);
      return;
    }
    if (!moved.current) return;
    const event = d.event;
    const original = event.google
      ? event
      : persistedEvents.find((item) => item.id === event.id);
    if (original)
      void updateEvent(
        { ...original, ...next },
        { ...event, displayStart: event.occurrenceStart ?? event.displayStart },
        UpdateType.THIS,
      );
  }
  const position = (day: Date, start: Date, end: Date) => ({
    top: ((+start - +startOfTaipeiDay(day)) * h) / 3600000,
    height: Math.max(16, ((+end - +start) * h) / 3600000),
  });
  return (
    <div
      className="h-full overflow-x-auto"
      ref={scrollArea}
      onScroll={(e) => {
        if (hourLabels.current)
          hourLabels.current.style.transform =
            "translateX(" + e.currentTarget.scrollLeft + "px)";
      }}
    >
      <div
        className="flex h-full flex-col"
        style={{
          minWidth: count === 1 ? undefined : "min(776px, max(100%, 622px))",
        }}
      >
        <div className="ml-12 flex">
          {days.map((day) => (
            <div
              key={+day}
              className="flex flex-1 items-center justify-center gap-1 py-2 text-xs text-muted-foreground"
            >
              {label(day)}
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-full text-sm font-medium text-foreground",
                  isTaipeiToday(day) && "bg-primary text-primary-foreground",
                )}
              >
                {label(day, "d")}
              </span>
            </div>
          ))}
        </div>
        {lanes > 0 && (
          <div className="flex max-h-[25dvh] shrink-0 overflow-auto pb-1">
            <div className="sticky left-0 z-20 w-12 shrink-0 bg-background text-center text-xs text-muted-foreground">
              {t.form.all_day}
              {lanes > 2 && (
                <button
                  className="block w-full text-primary"
                  onClick={() => expand(!expanded)}
                  aria-expanded={expanded}
                >
                  {expanded ? t.collapse : "+" + (lanes - 2)}
                </button>
              )}
            </div>
            <div className="relative flex-1" style={{ height: rows * 22 }}>
              <Spans bars={bars} columns={count} limit={rows} />
            </div>
          </div>
        )}
        <div
          ref={displayContainer}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t"
        >
          <div className="flex" style={{ height: 24 * h }}>
            <div
              ref={hourLabels}
              className="relative z-20 w-12 shrink-0 bg-background text-center text-xs tabular-nums text-muted-foreground"
            >
              {hours.map((hour) => (
                <div key={hour} style={{ height: h }}>
                  {String(hour).padStart(2, "0")}:00
                </div>
              ))}
            </div>
            <div
              ref={grid}
              className="flex flex-1 select-none"
              onContextMenu={(e) => {
                if (held.current) e.preventDefault();
              }}
              onPointerCancel={() => {
                clearPress();
                drag.current = undefined;
                setPreview(undefined);
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5)
                  return;
                if (e.pointerType === "touch" && !d.event && !held.current) {
                  clearPress();
                  return;
                }
                moved.current = true;
                setPreview(range(e, d));
              }}
              onPointerUp={finish}
              onClickCapture={(e) => {
                if (moved.current && e.detail) {
                  e.preventDefault();
                  e.stopPropagation();
                  moved.current = false;
                }
              }}
            >
              {days.map((day, i) => (
                <div
                  key={+day}
                  className={cn(
                    "relative min-w-0 flex-1 overflow-hidden border-l",
                    isTaipeiToday(day) && "bg-primary/[0.035]",
                  )}
                >
                  {hours.map((hour) => (
                    <button
                      key={hour}
                      className="block w-full border-b hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      style={{ height: h }}
                      aria-label={t.accessibility.create_event_on_date.replace(
                        "{date}",
                        label(day, "PPP") + " " + hour + ":00",
                      )}
                      onPointerDown={(e) => begin(e)}
                      onClick={(e) => {
                        if (!e.detail)
                          setDraft({
                            start: at(day, hour * 60),
                            end: at(day, hour * 60 + 60),
                          });
                      }}
                    />
                  ))}
                  {overlays[i].map((e) => (
                    <div
                      key={e.id}
                      className="pointer-events-none absolute inset-x-0 truncate rounded text-xs opacity-60"
                      style={{
                        ...position(day, e.displayStart, e.displayEnd),
                        ...eventTint(e.color),
                      }}
                    >
                      {e.title}
                    </div>
                  ))}
                  {layout[i].map(({ items, hidden }) => (
                    <div
                      className="isolate"
                      key={items[0].event.id + +items[0].event.displayStart}
                    >
                      {items.map((item, index) => {
                        const e = item.event;
                        const info = special(e);
                        const editable = canEdit(e);
                        return (
                          <EventPopover key={e.id + +e.displayStart} event={e}>
                            <button
                              onPointerDown={(ev) => begin(ev, e)}
                              className={cn(
                                "absolute flex flex-col overflow-hidden rounded-md px-1 py-0.5 text-left text-xs leading-4 ring-1 ring-background hover:brightness-95 focus-visible:!z-[999] focus-visible:ring-2 focus-visible:ring-ring",
                                editable && "touch-none cursor-grab",
                                info?.type === "no_class" && "line-through",
                              )}
                              style={{
                                ...position(day, e.displayStart, e.displayEnd),
                                ...eventTint(e.color),
                                ...horizontal(item),
                                zIndex: index + 1,
                              }}
                            >
                              <span
                                className={cn(
                                  "w-full shrink-0 font-medium",
                                  count === 1
                                    ? "line-clamp-2 break-words"
                                    : "truncate",
                                )}
                              >
                                {e.isTa && <TaBadge />}
                                {e.title}
                              </span>
                              <span className="w-full shrink-0 truncate text-[11px] tabular-nums text-muted-foreground">
                                {formatTaipei(e.displayStart, "HH:mm")}–
                                {formatTaipei(e.displayEnd, "HH:mm")}
                              </span>
                              {(info || e.location) && (
                                <span className="w-full shrink-0 truncate text-[11px] text-muted-foreground">
                                  {info?.title ?? e.location}
                                </span>
                              )}
                              {!e.isTa && <EventSource event={e} />}
                              {editable && (
                                <span
                                  data-resize
                                  className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize hover:bg-foreground/20"
                                />
                              )}
                            </button>
                          </EventPopover>
                        );
                      })}
                      {!!hidden.length && (
                        <div
                          className="absolute right-0"
                          style={{
                            zIndex: items.length + 1,
                            top: position(
                              day,
                              hidden[0].displayStart,
                              hidden[0].displayEnd,
                            ).top,
                          }}
                        >
                          <EventOverflow compact events={hidden} />
                        </div>
                      )}
                    </div>
                  ))}
                  {preview &&
                    preview.end > startOfTaipeiDay(day) &&
                    preview.start < at(day, 1440) && (
                      <div
                        className="pointer-events-none absolute z-[5] rounded bg-primary/80 p-1 text-xs text-primary-foreground"
                        style={ghost(day, i, preview)}
                      >
                        {formatTaipei(preview.start, "HH:mm")}–
                        {formatTaipei(preview.end, "HH:mm")}
                      </div>
                    )}
                  {isTaipeiToday(day) && <CurrentTimePointer />}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {draft && (
        <AddEventButton
          openDialog
          defaultEvent={{ ...draft, allDay: false }}
          onOpenChange={() => setDraft(undefined)}
          onEventAdded={addEvent}
        />
      )}
    </div>
  );
}
