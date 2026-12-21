import { getTaipeiDay, startOfTaipeiDay, addTaipeiDays } from "./dates";
import {
  createTimetableFromCoursesAndCustomItems,
  getTimetableDataTimeRange,
} from "./timetable";
import {
  filterHiddenCourses,
  type HiddenCourseMap,
} from "./timetableVisibility";
import type { TaSlots } from "./taSlots";
import type { MinimalCourse } from "@/types/courses";
import type { CustomTimetableItemInput } from "@/types/timetable";

export function remainingClasses(
  now: Date,
  courses: MinimalCourse[],
  items: CustomTimetableItemInput[],
  preferences: { hiddenCourses: HiddenCourseMap; taSlots?: TaSlots },
) {
  const start = startOfTaipeiDay(now);
  const weekday = (getTaipeiDay(now) + 6) % 7;
  let next = addTaipeiDays(start, 1).getTime();
  let count = 0;
  const slots = createTimetableFromCoursesAndCustomItems(
    filterHiddenCourses(courses, preferences.hiddenCourses),
    items,
    {},
    preferences.taSlots,
  );
  for (const slot of slots) {
    if (slot.dayOfWeek !== weekday) continue;
    const end = start.getTime() + getTimetableDataTimeRange(slot).end * 60000;
    if (end > now.getTime()) {
      count++;
      next = Math.min(next, end);
    }
  }
  return { count, next };
}
