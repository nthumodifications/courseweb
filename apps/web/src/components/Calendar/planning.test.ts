import { expect, test } from "bun:test";
import { freeSlots, quickDraft } from "./planning";
import { formatTaipei, fromTaipeiDateKey } from "@/helpers/dates";
const now = new Date("2026-10-04T16:01Z");
const when = (date: Date) => formatTaipei(date, "MM-dd HH:mm");
const cases = [
  [
    "\u660e\u5929\u4e0b\u53483\u9ede\u52305\u9ede \u8ddf\u6559\u6388\u958b\u6703 @\u53f0\u9054\u9928",
    "10-06 15:00",
    "10-06 17:00",
    "\u8ddf\u6559\u6388\u958b\u6703",
    "\u53f0\u9054\u9928",
  ],
  [
    "\u9031\u4e94 \u671f\u672b\u5831\u544a",
    "10-09 00:00",
    "10-09 23:59",
    "\u671f\u672b\u5831\u544a",
  ],
  ["Fri 3pm lab meeting", "10-09 15:00", "10-09 16:00", "lab meeting"],
  ["\u9031\u4e09 789", "10-07 15:30", "10-07 18:20", ""],
  ["Wednesday 789 lab", "10-07 15:30", "10-07 18:20", "lab"],
  ["Friday periods ab lab", "10-09 18:30", "10-09 20:20", "lab"],
  ["mon 4n5 lunch", "10-05 11:10", "10-05 14:10", "lunch"],
  [
    "\u661f\u671f\u5929 \u4e0a\u534812\u9ede\u534a call",
    "10-11 00:30",
    "10-11 01:30",
    "call",
  ],
  [
    "Tomorrow 12pm lunch @Room 302",
    "10-06 12:00",
    "10-06 13:00",
    "lunch",
    "Room 302",
  ],
  ["today 11:45pm to 1am study", "10-05 23:45", "10-06 01:00", "study"],
  ["2026-12-31 23:30 countdown", "12-31 23:30", "01-01 00:30", "countdown"],
  ["sun 08:10-09:30 run", "10-11 08:10", "10-11 09:30", "run"],
  ["Sat 24:15 invalid", "10-10 00:00", "10-10 23:59", "24:15 invalid"],
  ["Friday 791", "10-09 00:00", "10-09 23:59", "791"],
  ["mail me@example.com", "10-05 00:00", "10-05 23:59", "mail me@example.com"],
  ["3pm lab", "10-05 15:00", "10-05 16:00", "lab"],
  ["Fri 13pm lab", "10-09 00:00", "10-09 23:59", "13pm lab"],
  ["today 12:61", "10-05 00:00", "10-05 23:59", "12:61"],
];
for (const [input, start, end, title, location = ""] of cases)
  test(input, () => {
    const draft = quickDraft(input, now);
    expect([
      when(draft.start),
      when(draft.end),
      draft.title,
      draft.location,
      draft.allDay,
    ]).toEqual([start, end, title, location, end.endsWith("23:59")]);
  });
const busy = (input: string) => ({
  ...quickDraft(input, now),
  id: input,
  repeat: null,
  actualEnd: null,
  color: "",
  tag: "",
});
test("merge nested and overlapping intervals, omit short gaps and clip to working hours", () => {
  const result = freeSlots(
    [fromTaipeiDateKey("2026-10-05")],
    [
      "07:00-09:00",
      "08:00-10:00",
      "09:00-09:15",
      "10:20-11:00",
      "11:30-12:00",
      "20:00-23:30",
    ].map(busy),
  );
  expect(result.map((s) => [when(s.start), when(s.end)])).toEqual([
    ["10-05 11:00", "10-05 11:30"],
    ["10-05 12:00", "10-05 20:00"],
  ]);
});
test("all-day personal blocks occupy a day, academic notices do not", () => {
  const days = [fromTaipeiDateKey("2026-10-05")];
  expect(freeSlots(days, [busy("trip")])).toHaveLength(0);
  expect(freeSlots(days, [{ ...busy("notice"), tag: "NTHU" }])).toHaveLength(1);
});

test("free time never offers hours that have passed", () => {
  const day = new Date("2026-12-21T16:00:00Z");
  const at = (time: string) => new Date(`2026-12-22T${time}:00+08:00`);
  expect(freeSlots([day], [], at("14:10"))).toEqual([
    { start: at("14:30"), end: at("22:00"), allDay: false },
  ]);
  expect(freeSlots([day], [], at("21:50"))).toEqual([]);
});
