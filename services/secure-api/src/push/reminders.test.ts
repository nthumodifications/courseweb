import { expect, test, mock } from "bun:test";
import type { PushSubscription } from "@prisma/client";
import { sessionsForDay, dueReminders } from "./sessions";
import { deliver, teachingSemester } from "./reminders";
import { dateParts } from "./notifier";

const course = {
  raw_id: "a",
  name_en: "Math",
  name_zh: "Math",
  times: ["M2M1T1", "M4"],
  venues: ["101", "DELTA 107"],
};
const prefs = {
  classReminderMinutes: 10,
  classEndReminder: true,
  language: "en",
} as const;
const monday = sessionsForDay(0, [course], {});
test("merges consecutive periods, preserves gaps and matches rooms by day", () => {
  expect(monday.map((s) => [s.start, s.end, s.room])).toEqual([
    [480, 590, "101"],
    [670, 720, "DELTA 107"],
  ]);
  expect(sessionsForDay(1, [course], {})).toMatchObject([
    { start: 480, end: 530 },
  ]);
  expect(sessionsForDay(2, [course], {})).toEqual([]);
});
test("hidden courses are excluded, TA periods and custom slots remain", () => {
  const sessions = sessionsForDay(
    0,
    [course, { ...course, raw_id: "b" }],
    {
      hiddenCourses: { b: true },
      taCourses: { a: true },
      taSlots: { a: ["M4"] },
    },
    [
      {
        id: "c",
        title: "Lab",
        slots: [{ day: 0, start: "13:40", end: "14:00" }],
      },
    ],
  );
  expect(sessions.map((s) => [s.id, s.ta])).toEqual([
    ["a", false],
    ["a", true],
    ["custom:c", false],
  ]);
});
test("Taipei start and end windows include exactly one minute", () => {
  for (const [time, count] of [
    ["23:49:59", 0],
    ["23:50:00", 1],
    ["23:50:59", 1],
    ["23:51:00", 0],
    ["01:48:59", 0],
    ["01:49:00", 1],
    ["01:50:00", 0],
  ] as const) {
    const { hour, minute } = dateParts(new Date("2026-10-04T" + time + "Z"));
    expect(dueReminders(monday, hour * 60 + minute, prefs)).toHaveLength(count);
  }
  expect(
    dueReminders(monday, 589, { ...prefs, classReminderMinutes: null })[0]
      ?.payload,
  ).toMatchObject({
    body: "Next class: Math, DELTA 107",
    url: "/en/timetable",
  });
  expect(
    dueReminders(monday, 589, { ...prefs, classEndReminder: false }),
  ).toEqual([]);
});
test("skips holidays and semester breaks, including on the semester boundary", () => {
  const date = "2026-10-05";
  const terms = [
    {
      id: "11510",
      begins: new Date(date + "T00:00:00"),
      ends: new Date(date + "T00:00:00"),
    },
  ];
  expect(teachingSemester(date, terms, [])).toBe("11510");
  expect(teachingSemester(date, terms, [date])).toBeUndefined();
  expect(teachingSemester("2026-10-06", terms, [])).toBeUndefined();
});
test("overlapping ticks and retries claim each simultaneous class once", async () => {
  const keys = new Set<string>();
  const reserve = async (_: PushSubscription, date: string, key: string) => {
    const before = keys.size;
    return keys.add(date + key).size - before;
  };
  const send = mock(async () => ({ ok: true, status: 201 }));
  const sessions = sessionsForDay(0, [course, { ...course, raw_id: "b" }], {});
  const tick = () =>
    deliver(
      prefs as PushSubscription,
      sessions,
      "2026-10-05",
      470,
      reserve,
      send,
    );
  await Promise.all([tick(), tick()]);
  await tick();
  expect(send).toHaveBeenCalledTimes(2);
});
