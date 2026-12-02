import { getSemester } from "@courseweb/shared";

const millisecondsPerDay = 24 * 60 * 60 * 1000;

export const getCourseStaleDays = (
  updatedAt: string | null | undefined,
  semester: string,
  now: Date,
): number | null => {
  if (!updatedAt || getSemester(now)?.id !== semester) return null;
  const age = (now.getTime() - Date.parse(updatedAt)) / millisecondsPerDay;
  return age > 3 ? Math.floor(age) : null;
};
