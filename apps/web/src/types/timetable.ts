import { MinimalCourse } from "@/types/courses";

export const CUSTOM_TIMETABLE_DAYS = [
  "M",
  "T",
  "W",
  "R",
  "F",
  "S",
  "U",
] as const;
export type CustomTimetableDay = (typeof CUSTOM_TIMETABLE_DAYS)[number];

export type CustomTimetableSlot = {
  /** 0 = Monday through 6 = Sunday. */
  day: number;
  /** Asia/Taipei wall-clock time in stable 24-hour HH:mm form. */
  start: string;
  /** Asia/Taipei wall-clock time in stable 24-hour HH:mm form. */
  end: string;
};

export type CustomTimetableItem = {
  /** Single occurrence in Asia/Taipei. Omit for a weekly item. */
  date?: string;
  id: string;
  title: string;
  shortCode?: string;
  venue?: string;
  note?: string;
  color: string;
  slots: CustomTimetableSlot[];
};

/** Read-only compatibility shape accepted from pre-freeform shares. */
export type LegacyCustomTimetableItem = Omit<CustomTimetableItem, "slots"> & {
  schedule: string[];
};

export type CustomTimetableItemInput =
  | CustomTimetableItem
  | LegacyCustomTimetableItem;

export type CustomTimetableStorage = Record<string, CustomTimetableItem[]>;
export type CustomTimetableStorageInput = Record<
  string,
  CustomTimetableItemInput[]
>;
export type TimeSlot = {
  time: string;
  start: string;
  end: string;
};

export type TimetableDim = {
  header: {
    width: number;
    height: number;
  };
  timetable: {
    width: number;
    height: number;
  };
  extendedHours?: TimetableExtendedHoursGeometry;
};

export type TimetableBandGeometry = {
  start: number;
  end: number;
  size: number;
  pixelsPerMinute: number;
};

export type TimetableExtendedHoursGeometry = {
  gridStart: number;
  gridEnd: number;
  gridSize: number;
  gridPixelsPerMinute: number;
  pre: TimetableBandGeometry | null;
  late: TimetableBandGeometry | null;
};

export type CourseTimeslotData = {
  course: MinimalCourse;
  venue: string;
  dayOfWeek: number;
  startTime: number;
  endTime: number;
  color: string;
  textColor: string;
  customItem?: CustomTimetableItem;
  customSlot?: CustomTimetableSlot;
};

export type CourseTimeslotDataWithFraction = CourseTimeslotData & {
  /** Left edge (vertical) or top edge (horizontal) as a share of the day, 0–1. */
  stackOffset: number;
  /** Width (vertical) or height (horizontal) as a share of the day, 0–1. */
  stackSize: number;
  /** Drawing order for stacked blocks; 0 is the bottom layer. */
  stackLayer: number;
  timeSlots: string[];
};
