import { useEffect, useRef } from "react";
import { useInstantSearch } from "react-instantsearch";
import { useLocation } from "react-router-dom";
import type { UiState } from "instantsearch.js";

/**
 * Applies links to a filtered search while the search is already open, such as
 * the new-semester banner or a department link in a course's details. The search
 * reads its URL once and on browser back; router links change it silently.
 * Applying it again after a browser back is harmless.
 */
const FollowSearchLinks = ({ router }: { router: { read: () => UiState } }) => {
  const location = useLocation();
  const { setIndexUiState } = useInstantSearch();
  const appliedKey = useRef(location.key);

  useEffect(() => {
    if (appliedKey.current === location.key) return;
    appliedKey.current = location.key;
    const isSearchLink =
      /^\/[^/]+\/courses\/?$/.test(location.pathname) &&
      new URLSearchParams(location.search).toString().includes("nthu_courses");
    if (!isSearchLink) return;
    const next = router.read().nthu_courses ?? {};
    setIndexUiState((current) => ({
      ...next,
      menu: {
        ...next.menu,
        // A link without a semester means the one being browsed.
        ...(next.menu?.semester || !current.menu?.semester
          ? {}
          : { semester: current.menu.semester }),
      },
    }));
  }, [location, router, setIndexUiState]);

  return null;
};

export default FollowSearchLinks;
