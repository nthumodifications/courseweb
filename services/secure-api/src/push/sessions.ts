import { scheduleTimeSlots, parseSlotTime } from "@courseweb/shared";
import { z } from "zod";
import type { PushLanguage } from "../api/push";
import copy from "./reminderCopy.json";

const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const custom = z.object({
  id: z.string(),
  title: z.string().min(1),
  venue: z.string().optional(),
  slots: z.array(z.object({ day: z.number(), start: clock, end: clock })),
});
const flags = z.record(z.string(), z.boolean()).catch({});
const display = z.object({
  hiddenCourses: flags,
  taCourses: flags,
  taSlots: z.record(z.string(), z.array(z.string())).catch({}),
});
export type Course = {
  raw_id: string;
  name_zh: string | null;
  name_en: string | null;
  times: string[] | null;
  venues: string[] | null;
};
type Session = {
  id: string;
  zh: string;
  en: string;
  room: string;
  start: number;
  end: number;
  time: string;
  ta: boolean;
};
const minutes = (clock: string) => {
  const [h, m] = parseSlotTime(clock);
  return h * 60 + m;
};

export function sessionsForDay(
  day: number,
  courses: Course[],
  preferences: unknown,
  items: unknown = [],
) {
  const { hiddenCourses, taCourses, taSlots } = display.parse(
    preferences &&
      typeof preferences === "object" &&
      !Array.isArray(preferences)
      ? preferences
      : {},
  );
  const sessions: Session[] = [];
  for (const course of courses) {
    const id = course.raw_id;
    if (hiddenCourses[id] === true) continue;
    const periods = new Map<string, string>();
    course.times?.forEach((time, i) => {
      for (const code of time?.replace(/\s/g, "").match(/../g) ?? [])
        periods.set(code, course.venues?.[i] ?? "");
    });
    let previous: Session | undefined;
    for (const slot of scheduleTimeSlots) {
      const code = "MTWRFSU".charAt(day) + slot.time;
      const room = periods.get(code);
      if (room === undefined) {
        previous = undefined;
        continue;
      }
      const selected = taSlots[id];
      const ta =
        taCourses[id] === true &&
        (!selected?.length || selected.includes(code));
      if (previous) {
        previous.end = minutes(slot.end);
        previous.ta ||= ta;
        continue;
      }
      previous = {
        id,
        zh: course.name_zh || course.name_en || id,
        en: course.name_en || course.name_zh || id,
        room,
        ta,
        start: minutes(slot.start),
        end: minutes(slot.end),
        time: slot.start,
      };
      sessions.push(previous);
    }
  }
  if (Array.isArray(items))
    for (const item of items) {
      const parsed = custom.safeParse(item);
      if (!parsed.success) continue;
      const { id, title, venue, slots } = parsed.data;
      for (const { day: d, start, end } of slots) {
        if (d === day && start < end)
          sessions.push({
            id: "custom:" + id,
            zh: title,
            en: title,
            room: venue ?? "",
            ta: false,
            start: minutes(start),
            end: minutes(end),
            time: start,
          });
      }
    }
  return sessions.sort((a, b) => a.start - b.start);
}

type ReminderPrefs = {
  classReminderMinutes: number | null;
  classEndReminder: boolean;
  language: PushLanguage;
};
export function dueReminders(
  sessions: Session[],
  minute: number,
  prefs: ReminderPrefs,
) {
  const { language, classReminderMinutes: lead } = prefs;
  const words = copy[language];
  const name = (s: Session) =>
    (s.ta ? "TA · " : "") + (language === "en" ? s.en : s.zh);
  const location = (label: string, s: Session) =>
    [label, s.room].filter(Boolean).join(words.separator);
  const reminders = [];
  for (const session of sessions) {
    const start = lead !== null && minute === session.start - lead;
    const end = prefs.classEndReminder && minute === session.end - 1;
    if (!start && !end) continue;
    const next = sessions.find((s) => s.start >= session.end);
    const key = JSON.stringify([
      session.id,
      session.start,
      start ? "start" : "end",
    ]);
    const title = (start ? words.start : words.end)
      .replace("{minutes}", String(lead))
      .replace("{name}", () => name(session));
    const body = start
      ? location(session.time, session)
      : next
        ? words.next + location(name(next), next)
        : words.last;
    reminders.push({
      key,
      payload: {
        title,
        body,
        url: `/${language}/timetable`,
        tag: `class-${key}`,
      },
    });
  }
  return reminders;
}
