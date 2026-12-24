import { useEffect, useRef } from "react";
import { useInstantSearch } from "react-instantsearch";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { useDefaultSemesterId } from "@/hooks/useSemesters";

/**
 * Moves the timetable along when the search switches to the current or next
 * semester. Looking something up in a past semester leaves it alone.
 */
const RememberSearchSemester = () => {
  const { indexUiState } = useInstantSearch();
  const semester = indexUiState.menu?.semester;
  const current = useDefaultSemesterId();
  const { setSemester } = useUserTimetable();
  const previous = useRef(semester);

  useEffect(() => {
    const changed = previous.current && semester !== previous.current;
    previous.current = semester;
    if (changed && semester && semester >= current) setSemester(semester);
  }, [current, semester, setSemester]);

  return null;
};

export default RememberSearchSemester;
