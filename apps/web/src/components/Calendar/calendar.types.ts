import { CourseTimeslotData } from "@/types/timetable";
export interface RepeatDefinition {
  type: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  weekdays?: number[];
  /** Total occurrence slots when mode is count; inclusive local date cutoff when mode is date. */
  value: number;
  mode: "count" | "date";
}

export interface CalendarEvent {
  google?: import("./googleCalendar").Metadata;
  id: string;
  title: string;
  details?: string;
  location?: string;
  allDay: boolean;
  start: Date;
  end: Date;
  repeat: null | RepeatDefinition;
  color: string;
  tag: string;
  courseId?: string | null;
  excludedDates?: Date[];
  parentId?: string;
  readonly?: boolean;
}

export interface CalendarEventInternal extends CalendarEvent {
  sourceId?: import("@/hooks/useCalendarSources").CalendarSourceId;
  courseDate?: Pick<
    import("@/hooks/useCourseDates").CourseDate,
    "type" | "title"
  >;
  isTa?: boolean;
  external?: { name: string; url?: string };
  /** Materialized recurrence bound written by getActualEndDate for storage/query compatibility. */
  actualEnd: Date | null;
}

export interface DisplayCalendarEvent extends CalendarEventInternal {
  occurrenceStart?: Date;
  displayStart: Date;
  displayEnd: Date;
}

export type TimetableSyncRequest = {
  semester: string;
  courses: CourseTimeslotData[];
  reason: "modified" | "new";
};
