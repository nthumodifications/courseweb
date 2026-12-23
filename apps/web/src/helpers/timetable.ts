import { getTaipeiDateKey } from "./dates";
import { isSameWeek, parseISO } from "date-fns";
import { timetableDayCodes, splitPeriods, type TaSlots } from "./taSlots";
import { scheduleTimeSlots, timetableColors } from "@courseweb/shared";
import {
  CourseTimeslotData,
  CustomTimetableItem,
  CustomTimetableItemInput,
  CustomTimetableSlot,
  TimetableBandGeometry,
  TimetableExtendedHoursGeometry,
} from "@/types/timetable";
import { MinimalCourse } from "@/types/courses";
import { getContrastColor } from "./colors";
import { hasTimes } from "./courses";
import { normalizeCustomTimetableItem } from "@/hooks/syncedStorage";

/** Decode semester_1121 without mutating or discarding the source value. */
export const migrateLegacySemesterCourses = (
  raw: string | null,
): Record<string, string[]> | null => {
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !Array.isArray(parsed) ||
      parsed.length === 0 ||
      !parsed.every(
        (courseId): courseId is string =>
          typeof courseId === "string" && courseId.length >= 5,
      )
    ) {
      return null;
    }

    const migrated: Record<string, string[]> = {};
    for (const courseId of parsed) {
      const semester = courseId.slice(0, 5);
      migrated[semester] = [
        ...new Set([...(migrated[semester] ?? []), courseId]),
      ];
    }
    return migrated;
  } catch {
    return null;
  }
};

export const getUnresolvedCourseIds = (
  storedIds: readonly string[],
  resolvedCourses: readonly Pick<MinimalCourse, "raw_id">[],
) => {
  const resolvedIds = new Set(resolvedCourses.map((course) => course.raw_id));
  return storedIds.filter((courseId) => !resolvedIds.has(courseId));
};

/** Reorders resolved courses and retains unresolved stored IDs after them. */
export const reorderStoredCourseIdsByCredits = (
  storedIds: readonly string[],
  resolvedCourses: readonly Pick<MinimalCourse, "raw_id" | "credits">[],
) => {
  const storedIdSet = new Set(storedIds);
  const sortedResolvedIds = [...resolvedCourses]
    .filter((course) => storedIdSet.has(course.raw_id))
    .sort((left, right) => right.credits - left.credits)
    .map((course) => course.raw_id);
  const unresolvedIds = getUnresolvedCourseIds(storedIds, resolvedCourses);
  return [...sortedResolvedIds, ...unresolvedIds];
};

export const canSortTimetableCourses = (isLoading: boolean, error: unknown) =>
  !isLoading && !error;

export type TimetableCourseListStatus = "loading" | "error" | "empty" | "ready";

export const getTimetableCourseListStatus = (
  isLoading: boolean,
  error: unknown,
  resolvedCount: number,
  unresolvedCount: number,
): TimetableCourseListStatus => {
  if (isLoading) return "loading";
  if (error) return "error";
  if (resolvedCount === 0 && unresolvedCount === 0) return "empty";
  return "ready";
};

export const timeToMinutes = (time: string): number => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

export const timetableGridStart = timeToMinutes(scheduleTimeSlots[0]!.start);
export const timetableGridEnd = timeToMinutes(scheduleTimeSlots.at(-1)!.end);

export type CustomTimetableSlotClassification = "grid" | "start" | "end";

/**
 * Custom slots are placed according to their start time. A block that starts
 * in school hours stays in the grid even when it continues into late hours.
 */
export const classifyCustomTimetableSlot = (
  slot: CustomTimetableSlot,
  gridStart = timetableGridStart,
  gridEnd = timetableGridEnd,
): CustomTimetableSlotClassification => {
  const { start } = getCustomSlotTimeRange(slot);
  if (start < gridStart) return "start";
  if (start >= gridEnd) return "end";
  return "grid";
};

export const getCustomSlotTimeRange = (slot: CustomTimetableSlot) => ({
  start: timeToMinutes(slot.start),
  end: timeToMinutes(slot.end),
});

export const formatTimetableClock = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
};

export const TIMETABLE_BAND_MIN_HEIGHT = 48;
export const TIMETABLE_BAND_MAX_HEIGHT = 240;

export type TimetableOffGridBounds = {
  preStart: number | null;
  lateEnd: number | null;
};

/** Finds the clock extent needed by custom slots outside the school grid. */
export const getTimetableOffGridBounds = (
  data: CourseTimeslotData[],
  gridStart = timetableGridStart,
  gridEnd = timetableGridEnd,
): TimetableOffGridBounds => {
  let preStart: number | null = null;
  let lateEnd: number | null = null;

  data.forEach((slot) => {
    if (!slot.customSlot) return;
    const range = getCustomSlotTimeRange(slot.customSlot);
    const classification = classifyCustomTimetableSlot(
      slot.customSlot,
      gridStart,
      gridEnd,
    );

    if (classification === "start") {
      preStart =
        preStart === null ? range.start : Math.min(preStart, range.start);
    }
    if (classification === "end" || range.end > gridEnd) {
      lateEnd = lateEnd === null ? range.end : Math.max(lateEnd, range.end);
    }
  });

  return { preStart, lateEnd };
};

/**
 * Pixels per minute for the extended regions. This is deliberately a constant
 * and NOT derived from the measured grid: the region rows live inside the same
 * table that is being measured, so sizing them from that measurement is a
 * closed loop — the rows change the cell height that produced them, the
 * ResizeObserver fires, and the renderer never settles. Three separate
 * attempts at this feature hung the timetable page that way.
 */
const BAND_PIXELS_PER_MINUTE = 0.6;

const createTimetableBandGeometry = (
  start: number,
  end: number,
  _gridPixelsPerMinute: number,
  minHeight: number,
  maxHeight: number,
): TimetableBandGeometry => {
  const duration = Math.max(0, end - start);
  const naturalSize = duration * BAND_PIXELS_PER_MINUTE;
  const size = Math.min(maxHeight, Math.max(minHeight, naturalSize));
  return {
    start,
    end,
    size,
    pixelsPerMinute: duration > 0 ? size / duration : 0,
  };
};

export const getTimetableExtendedHoursGeometry = (
  data: CourseTimeslotData[],
  gridSize: number,
  minHeight = TIMETABLE_BAND_MIN_HEIGHT,
  maxHeight = TIMETABLE_BAND_MAX_HEIGHT,
  gridStart = timetableGridStart,
  gridEnd = timetableGridEnd,
): TimetableExtendedHoursGeometry => {
  const { preStart, lateEnd } = getTimetableOffGridBounds(
    data,
    gridStart,
    gridEnd,
  );
  const gridDuration = gridEnd - gridStart;
  const gridPixelsPerMinute = gridDuration > 0 ? gridSize / gridDuration : 0;

  return {
    gridStart,
    gridEnd,
    gridSize,
    gridPixelsPerMinute,
    pre:
      preStart === null
        ? null
        : createTimetableBandGeometry(
            preStart,
            gridStart,
            gridPixelsPerMinute,
            minHeight,
            maxHeight,
          ),
    late:
      lateEnd === null
        ? null
        : createTimetableBandGeometry(
            gridEnd,
            lateEnd,
            gridPixelsPerMinute,
            minHeight,
            maxHeight,
          ),
  };
};

export const getTimetableTimePosition = (
  minutes: number,
  geometry: TimetableExtendedHoursGeometry,
) => {
  const preSize = geometry.pre?.size ?? 0;
  if (geometry.pre && minutes <= geometry.gridStart) {
    return (minutes - geometry.pre.start) * geometry.pre.pixelsPerMinute;
  }
  if (minutes <= geometry.gridEnd) {
    return (
      preSize + (minutes - geometry.gridStart) * geometry.gridPixelsPerMinute
    );
  }
  return (
    preSize +
    geometry.gridSize +
    (minutes - geometry.gridEnd) * (geometry.late?.pixelsPerMinute ?? 0)
  );
};

export const getTimetableTimeRangePosition = (
  start: number,
  end: number,
  geometry: TimetableExtendedHoursGeometry,
) => {
  const startPosition = getTimetableTimePosition(start, geometry);
  const endPosition = getTimetableTimePosition(end, geometry);
  return {
    start: startPosition,
    end: endPosition,
    size: Math.max(0, endPosition - startPosition),
  };
};

export const getTimetableSlotTimes = (
  slot: Pick<CourseTimeslotData, "startTime" | "endTime">,
) => ({
  start: scheduleTimeSlots[slot.startTime],
  end: scheduleTimeSlots[slot.endTime],
});

export const getTimetableDataTimeRange = (slot: CourseTimeslotData) => {
  if (slot.customSlot) return getCustomSlotTimeRange(slot.customSlot);
  const { start, end } = getTimetableSlotTimes(slot);
  return {
    start: start ? timeToMinutes(start.start) : timetableGridStart,
    end: end ? timeToMinutes(end.end) : timetableGridEnd,
  };
};

const courseTimeSlotKeys = (slot: CourseTimeslotData) => {
  if (slot.customSlot) return [];
  return Array.from(
    { length: slot.endTime - slot.startTime + 1 },
    (_, index) => `${slot.dayOfWeek}:${slot.startTime + index}`,
  );
};

const overlapsForLayout = (
  left: CourseTimeslotData,
  right: CourseTimeslotData,
) => {
  if (left.dayOfWeek !== right.dayOfWeek) return false;
  if (!left.customSlot && !right.customSlot) {
    const rightKeys = new Set(courseTimeSlotKeys(right));
    return courseTimeSlotKeys(left).some((key) => rightKeys.has(key));
  }
  const leftRange = getTimetableDataTimeRange(left);
  const rightRange = getTimetableDataTimeRange(right);
  return leftRange.start < rightRange.end && rightRange.start < leftRange.end;
};

/**
 * How far a stacked block moves in from the left edge of the block under it,
 * as a share of that block's width (Google Calendar-style stacking, #1062).
 */
export const TIMETABLE_STACK_INDENT = 0.3;

type TimetableStackPlacement = {
  index: number;
  stackOffset: number;
  stackSize: number;
  stackLayer: number;
};

/**
 * Lays out overlapping blocks the way Google Calendar does (#1062):
 *
 * - A block that overlaps nothing drawn before it takes the full width.
 * - Blocks that start at the same time sit side by side.
 * - A block that starts later is drawn on top of the block it overlaps,
 *   moved in from that block's left edge by `TIMETABLE_STACK_INDENT` of its
 *   width, and reaching the right edge, so it stays wide and readable.
 *
 * Blocks are placed by day, start time, then longest first, so the result
 * does not depend on the order courses were added. `stackOffset` and
 * `stackSize` are shares of the day column (0–1); `stackLayer` is the drawing
 * order, with 0 at the bottom.
 */
export const addTimetableFractions = (data: CourseTimeslotData[]) => {
  const ranges = data.map(getTimetableDataTimeRange);
  const order = data
    .map((_, index) => index)
    .sort(
      (a, b) =>
        data[a]!.dayOfWeek - data[b]!.dayOfWeek ||
        ranges[a]!.start - ranges[b]!.start ||
        ranges[b]!.end - ranges[a]!.end ||
        a - b,
    );

  const placed: TimetableStackPlacement[] = [];
  const placements: TimetableStackPlacement[] = [];
  let position = 0;
  while (position < order.length) {
    const first = order[position]!;
    const batch = [first];
    while (position + batch.length < order.length) {
      const next = order[position + batch.length]!;
      if (
        data[next]!.dayOfWeek !== data[first]!.dayOfWeek ||
        ranges[next]!.start !== ranges[first]!.start
      ) {
        break;
      }
      batch.push(next);
    }

    // Stack on the topmost block already drawn under any block in the batch.
    const parent = placed
      .filter((below) =>
        batch.some((index) =>
          overlapsForLayout(data[index]!, data[below.index]!),
        ),
      )
      .reduce<
        TimetableStackPlacement | undefined
      >((top, below) => (!top || below.stackLayer >= top.stackLayer ? below : top), undefined);
    const offset = parent
      ? parent.stackOffset + parent.stackSize * TIMETABLE_STACK_INDENT
      : 0;
    const size = (1 - offset) / batch.length;
    const layer = parent ? parent.stackLayer + 1 : 0;

    batch.forEach((index, column) => {
      const placement = {
        index,
        stackOffset: offset + column * size,
        stackSize: size,
        stackLayer: layer,
      };
      placed.push(placement);
      placements[index] = placement;
    });
    position += batch.length;
  }

  return data.map((current, index) => ({
    ...current,
    stackOffset: placements[index]?.stackOffset ?? 0,
    stackSize: placements[index]?.stackSize ?? 1,
    stackLayer: placements[index]?.stackLayer ?? 0,
    timeSlots: courseTimeSlotKeys(current),
  }));
};

const getScheduleTimeIndex = ({ time }: { time: string }) =>
  scheduleTimeSlots.findIndex((period) => period.time === time);

export type TimetabledCourse = Pick<
  MinimalCourse,
  "raw_id" | "times" | "venues"
>;

type TimetableCourseSlot<Course> = Omit<CourseTimeslotData, "course"> & {
  course: Course;
};

export function createTimetableFromCourses(
  data: MinimalCourse[],
  colorMap?: Record<string, string>,
  taSlots?: TaSlots,
): CourseTimeslotData[];
export function createTimetableFromCourses<Course extends TimetabledCourse>(
  data: Course[],
  colorMap?: Record<string, string>,
  taSlots?: TaSlots,
): TimetableCourseSlot<Course>[];
export function createTimetableFromCourses<Course extends TimetabledCourse>(
  data: Course[],
  colorMap: Record<string, string> = colorMapFromCourses(
    data.map((i) => i.raw_id),
    timetableColors[Object.keys(timetableColors)[0]],
  ),
  taSlots: TaSlots = {},
): TimetableCourseSlot<Course>[] {
  const newTimetableData: TimetableCourseSlot<Course>[] = [];

  data!.forEach((course) => {
    if (!hasTimes(course)) return;
    course.times.forEach((timeString, index) => {
      const timeslots =
        timeString
          .replace(/\s/g, "")
          .match(/.{1,2}/g)
          ?.map((pair) => ({ day: pair[0]!, time: pair[1]! }))
          .filter(
            ({ day, time }) =>
              timetableDayCodes.includes(day) &&
              scheduleTimeSlots.some((period) => period.time === time),
          ) ?? [];
      const groupedTimeslots: { day: string; time: string }[][] = [];
      const timeslotsByDay = new Map<string, string[]>();
      for (const { day, time } of timeslots) {
        const dayTimes = timeslotsByDay.get(day) ?? [];
        dayTimes.push(time);
        timeslotsByDay.set(day, dayTimes);
      }
      for (const [day, dayTimes] of timeslotsByDay) {
        const periodIndexes = [
          ...new Set(
            dayTimes
              .map((time) =>
                scheduleTimeSlots.findIndex((period) => period.time === time),
              )
              .filter((periodIndex) => periodIndex >= 0),
          ),
        ].sort((left, right) => left - right);
        let group: string[] = [];
        for (const periodIndex of periodIndexes) {
          if (group.length > 0) {
            const previousIndex = scheduleTimeSlots.findIndex(
              (period) => period.time === group.at(-1),
            );
            if (periodIndex !== previousIndex + 1) {
              groupedTimeslots.push(group.map((time) => ({ day, time })));
              group = [];
            }
          }
          group.push(scheduleTimeSlots[periodIndex]!.time);
        }
        if (group.length > 0) {
          groupedTimeslots.push(group.map((time) => ({ day, time })));
        }
      }

      groupedTimeslots.forEach((group) => {
        const day = group[0]!.day;
        const times = group.map(getScheduleTimeIndex);
        const startTime = Math.min(...times);
        const endTime = Math.max(...times);
        const color = colorMap[course.raw_id] || "#555555";
        const block = {
          course,
          venue: course.venues?.[index] ?? "",
          dayOfWeek: timetableDayCodes.indexOf(day),
          startTime,
          endTime,
          color,
          textColor: getContrastColor(color),
        };
        const selected = taSlots[course.raw_id];
        if (selected?.length) {
          for (const { startTime, endTime } of splitPeriods(
            block.dayOfWeek,
            block.startTime,
            block.endTime,
            selected,
          )) {
            newTimetableData.push({ ...block, startTime, endTime });
          }
        } else newTimetableData.push(block);
      });
    });
  });
  return newTimetableData;
}

export const colorMapFromCourses = (courseIds: string[], colors?: string[]) => {
  const colorMap: { [id: string]: string } = {};
  const safeColors = colors ?? timetableColors[Object.keys(timetableColors)[0]];
  [...new Set(courseIds)]
    .sort((a, b) => a.localeCompare(b))
    .forEach((id, index) => {
      colorMap[id] = safeColors[index % safeColors.length];
    });
  return colorMap;
};

const customItemAsCourse = (item: CustomTimetableItem) =>
  ({
    raw_id: `custom-${item.id}`,
    name_zh: item.title,
    name_en: item.title,
    department: "CUSTOM",
    course: item.shortCode ?? "",
    class: "",
    credits: 0,
    venues: item.venue ? [item.venue] : [],
    times: [],
    teacher_zh: [],
    teacher_en: [],
  }) as unknown as MinimalCourse;

const nearestPeriodIndex = (minutes: number, end = false) => {
  const index = scheduleTimeSlots.findIndex((period) => {
    const periodMinutes = timeToMinutes(end ? period.end : period.start);
    return end ? periodMinutes >= minutes : periodMinutes > minutes;
  });
  return index >= 0 ? index : scheduleTimeSlots.length - 1;
};

export const createTimetableFromCustomItems = (
  items: CustomTimetableItemInput[],
  today = getTaipeiDateKey(new Date()),
): CourseTimeslotData[] => {
  const timetableData: CourseTimeslotData[] = [];
  const normalizedItems = items
    .map(normalizeCustomTimetableItem)
    .filter((item): item is CustomTimetableItem => item !== null);

  normalizedItems.forEach((item) => {
    if (
      item.date &&
      !isSameWeek(parseISO(item.date), parseISO(today), { weekStartsOn: 1 })
    )
      return;
    const customCourse = customItemAsCourse(item);
    item.slots.forEach((customSlot) => {
      const range = getCustomSlotTimeRange(customSlot);
      const color = item.color || "#555555";
      timetableData.push({
        course: customCourse,
        customItem: item,
        customSlot,
        venue: item.venue ?? "",
        dayOfWeek: customSlot.day,
        startTime: nearestPeriodIndex(range.start),
        endTime: nearestPeriodIndex(range.end, true),
        color,
        textColor: getContrastColor(color),
      });
    });
  });
  return timetableData;
};

export const createTimetableFromCoursesAndCustomItems = (
  courses: MinimalCourse[],
  customItems: CustomTimetableItemInput[],
  colorMap: { [courseId: string]: string } = colorMapFromCourses(
    courses.map((course) => course.raw_id),
    timetableColors[Object.keys(timetableColors)[0]],
  ),
  taSlots?: TaSlots,
) => [
  ...createTimetableFromCourses(courses, colorMap, taSlots),
  ...createTimetableFromCustomItems(customItems),
];
