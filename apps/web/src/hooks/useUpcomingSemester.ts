import { useCallback } from "react";
import { useLocalStorage } from "usehooks-ts";
import { useDefaultSemesterId, useSemesters } from "./useSemesters";

/**
 * The next semester, once someone has switched to it, so course search and the
 * timetable stay there across pages and visits. It lapses by itself when that
 * semester becomes the current one. Past semesters are never remembered.
 */
const useUpcomingSemester = () => {
  const current = useDefaultSemesterId();
  const semesters = useSemesters();
  const [stored, setStored] = useLocalStorage<string | null>(
    "upcoming_semester",
    null,
  );
  const upcoming =
    typeof stored === "string" &&
    stored > current &&
    semesters.some(({ id }) => id === stored)
      ? stored
      : undefined;
  const remember = useCallback(
    (semester: string) => setStored(semester > current ? semester : null),
    [current, setStored],
  );
  return { upcoming, remember };
};

export default useUpcomingSemester;
