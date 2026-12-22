import { test, expect } from "bun:test";
import { getTaipeiWeek, addTaipeiDays } from "@/helpers/dates";
import { allDayLayout } from "./allDayLayout";
import { eventsToDisplay } from "./calendar_utils";
const week = getTaipeiWeek(new Date("2026-12-22T00:00:00Z"));
const event = (a: number, b: number) => ({
  id: String(a),
  title: "Workshop",
  color: "",
  tag: "",
  repeat: null,
  actualEnd: null,
  allDay: true,
  start: addTaipeiDays(week[0], a),
  end: new Date(+addTaipeiDays(week[0], b) - 1),
});
test("all-day lanes clip across weeks and separate partial overlaps", () => {
  const bars = allDayLayout([event(-1, 3), event(2, 5), event(5, 10)], week);
  expect(bars.map((e) => [e.gridColumnStart, e.span, e.gridRowStart])).toEqual([
    [1, 3, 1],
    [3, 3, 2],
    [6, 2, 1],
  ]);
});
test("both overnight segments retain the original start and end", () => {
  const overnight = {
    ...event(0, 2),
    allDay: false,
    start: new Date(+week[1] - 3600000),
    end: new Date(+week[1] + 3600000),
  };
  for (let i = 0; i < 2; i++) {
    const [display] = eventsToDisplay([overnight], week[i], week[i + 1]);
    expect(display.start).toEqual(overnight.start);
    expect(display.end).toEqual(overnight.end);
    expect(+display.displayEnd - +display.displayStart).toBe(3600000);
  }
});
