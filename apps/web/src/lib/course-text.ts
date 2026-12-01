import { decode } from "html-entities";

/** Decode course data that is rendered as plain text, replacing NBSP with space. */
export const decodeCourseText = (value: string) =>
  decode(value).replace(/\u00a0/g, " ");

export const COURSE_INSTRUCTOR_SEPARATOR = " - ";
