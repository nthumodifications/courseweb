import { timetableDayCodes, type TaSlots } from "./taSlots";
import { scheduleTimeSlots } from "@courseweb/shared";
export type HiddenCourseMap = Record<string, boolean>;

export const normalizeCourseFlags = (value: unknown): Record<string, true> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, true] => entry[1] === true,
    ),
  );
};

export const pruneCourseFlags = (
  flags: Record<string, boolean>,
  courses: Record<string, readonly string[]>,
): Record<string, true> => {
  const courseIds = new Set(Object.values(courses).flat());
  return Object.fromEntries(
    Object.entries(flags).filter(
      (entry): entry is [string, true] =>
        entry[1] === true && courseIds.has(entry[0]),
    ),
  );
};

export const isCourseHidden = (
  courseId: string,
  hiddenCourses: HiddenCourseMap,
) => hiddenCourses[courseId] === true;

export const filterHiddenCourseIds = (
  courseIds: readonly string[],
  hiddenCourses: HiddenCourseMap,
) => courseIds.filter((courseId) => !isCourseHidden(courseId, hiddenCourses));

export const filterHiddenCourses = <T extends { raw_id: string }>(
  courses: readonly T[],
  hiddenCourses: HiddenCourseMap,
) => courses.filter((course) => !isCourseHidden(course.raw_id, hiddenCourses));

type TaPreferences = { taSlots?: TaSlots; taCourses: Record<string, true> };

export const isTaCourse = (id: string, prefs: TaPreferences) =>
  prefs.taCourses[id] === true;

export function setTaCourse<T extends TaPreferences>(
  id: string,
  enabled: boolean,
  prefs: T,
): T {
  const taCourses = { ...prefs.taCourses };
  if (enabled) taCourses[id] = true;
  else delete taCourses[id];
  if (!enabled && prefs.taSlots) {
    const taSlots = { ...prefs.taSlots };
    delete taSlots[id];
    return { ...prefs, taCourses, taSlots };
  }
  return { ...prefs, taCourses };
}

export const enrolledCourses = <T extends { raw_id: string }>(
  courses: readonly T[],
  prefs: TaPreferences,
) => courses.filter((course) => !isTaCourse(course.raw_id, prefs));

export function timetableCredits(
  courses: readonly { raw_id: string; credits: number | null }[],
  prefs: TaPreferences,
) {
  const enrolled = enrolledCourses(courses, prefs);
  return {
    totalCredits: enrolled.reduce(
      (total, course) => total + (course.credits ?? 0),
      0,
    ),
    taCount: courses.length - enrolled.length,
  };
}

export function isTaBlock(
  slot: { course: { raw_id: string }; dayOfWeek: number; startTime: number },
  prefs: TaPreferences,
) {
  const id = slot.course.raw_id;
  const selected = prefs.taSlots?.[id];
  return (
    isTaCourse(id, prefs) &&
    (!selected?.length ||
      selected.includes(
        timetableDayCodes.charAt(slot.dayOfWeek) +
          scheduleTimeSlots[slot.startTime]?.time,
      ))
  );
}
