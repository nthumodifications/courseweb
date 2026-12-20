import { scheduleTimeSlots } from "@courseweb/shared";

export type TaSlots = Record<string, string[]>;
export const timetableDayCodes = "MTWRFSU";
const codes = [...timetableDayCodes].flatMap((day) =>
  scheduleTimeSlots.map(({ time }) => day + time),
);

export function coursePeriods(times: readonly string[] | null) {
  const available = new Set(
    times?.flatMap((time) => time.replace(/\s/g, "").match(/../g) ?? []),
  );
  return codes.filter((code) => available.has(code));
}

export function normalizeTaSlots(
  value: unknown,
  flags: Record<string, true>,
  courses: readonly { raw_id: string; times: readonly string[] | null }[] = [],
): TaSlots {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: TaSlots = {};
  for (const [id, slots] of Object.entries(value)) {
    if (flags[id] !== true || !Array.isArray(slots)) continue;
    const course = courses.find((c) => c.raw_id === id);
    const valid = course ? coursePeriods(course.times) : codes;
    const selected = valid.filter((code) => slots.includes(code));
    if (selected.length && selected.length < valid.length)
      result[id] = selected;
  }
  return result;
}

export function splitPeriods(
  dayOfWeek: number,
  startTime: number,
  endTime: number,
  selected: string[],
) {
  const marked = (index: number) =>
    selected.includes(
      timetableDayCodes.charAt(dayOfWeek) + scheduleTimeSlots[index]!.time,
    );
  const groups = [];
  let start = startTime;
  for (let i = start + 1; i <= endTime + 1; i++) {
    if (i > endTime || marked(i) !== marked(start)) {
      groups.push({ startTime: start, endTime: i - 1, isTa: marked(start) });
      start = i;
    }
  }
  return groups;
}
