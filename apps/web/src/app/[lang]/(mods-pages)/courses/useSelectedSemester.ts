import { useInstantSearch } from "react-instantsearch";
import useCustomMenu from "./useCustomMenu";
import { useDefaultSemesterId } from "@/hooks/useSemesters";

/**
 * The semester the course search is showing.
 *
 * The menu's items stay empty until the first search response arrives, and on
 * a slow API fallback that can take seconds. Reading only the items meant the
 * page treated every semester as the default until then, so a semester other
 * than the default missed its "local index ready" signal and stayed on the
 * slow fallback for good. The UI state has the selected semester from the URL
 * or the selector straight away.
 */
const useSelectedSemester = () => {
  const defaultSemester = useDefaultSemesterId();
  const { items } = useCustomMenu({ attribute: "semester" });
  const { indexUiState } = useInstantSearch();
  return (
    indexUiState.menu?.semester ||
    items.find((item) => item.isRefined)?.value ||
    defaultSemester
  );
};

export default useSelectedSemester;
