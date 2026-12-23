import historyRouter from "instantsearch.js/es/lib/routers/history";
import type { UiState } from "instantsearch.js/es/types";

type DialogBackground = {
  pathname?: unknown;
  search?: unknown;
  hash?: unknown;
};

type BrowserDialogState = {
  usr?: {
    dialog?: {
      background?: DialogBackground;
    };
  };
};

const dialogBackground = (
  browserWindow: Window,
): DialogBackground | undefined => {
  const state = browserWindow.history.state as BrowserDialogState | null;
  const background = state?.usr?.dialog?.background;
  return background && typeof background === "object" ? background : undefined;
};

const hasDialogState = (browserWindow: Window) => {
  const background = dialogBackground(browserWindow);
  return typeof background?.pathname === "string";
};

const getLocation = (browserWindow: Window) => {
  const background = dialogBackground(browserWindow);
  if (typeof background?.pathname !== "string") return browserWindow.location;

  const location = new URL(browserWindow.location.href);
  location.pathname = background.pathname;
  location.search =
    typeof background.search === "string" ? background.search : "";
  location.hash = typeof background.hash === "string" ? background.hash : "";
  return location as unknown as Location;
};

const LAST_SEARCH_KEY = "last_course_search";

const rememberCourseSearch = (url: string, browserWindow: Window) => {
  const { pathname, search } = new URL(url, browserWindow.location.href);
  if (!/^\/[^/]+\/courses\/?$/.test(pathname)) return;
  try {
    browserWindow.sessionStorage.setItem(LAST_SEARCH_KEY, search);
  } catch {
    // Going back still works through the browser history.
  }
};

/** Query string of this tab's latest course search, or "". */
export const lastCourseSearch = (browserWindow: Window = window) => {
  try {
    return browserWindow.sessionStorage.getItem(LAST_SEARCH_KEY) ?? "";
  } catch {
    return "";
  }
};

/**
 * Keeps InstantSearch URL routing attached to the list entry while a course
 * dialog is on top of it. The search page remains mounted as the background
 * route, but its delayed native history writer must not create a third entry.
 *
 * `startSemester` replaces the semester in the URL on the first read only. The
 * timetable's add dialog leaves its filters in the URL when it closes, and they
 * must not bring back a semester the timetable has since moved away from.
 */
export const createCourseSearchRouter = <TRouteState extends object = UiState>(
  browserWindow = window,
  startSemester?: string,
) => {
  const router = historyRouter<TRouteState>({
    getLocation: () => getLocation(browserWindow),
    push: (url) => {
      if (hasDialogState(browserWindow)) return;
      rememberCourseSearch(url, browserWindow);
      const idx = (browserWindow.history.state as { idx?: unknown } | null)
        ?.idx;
      browserWindow.history.pushState(
        {
          usr: null,
          key: Math.random().toString(36).slice(2, 10),
          idx: (typeof idx === "number" ? idx : 0) + 1,
        },
        "",
        url,
      );
    },
    cleanUrlOnDispose: false,
  });

  const write = router.write.bind(router);
  router.write = (routeState) => {
    if (hasDialogState(browserWindow)) return;
    write(routeState);
  };

  if (startSemester) {
    const read = router.read.bind(router);
    let first = true;
    router.read = () => {
      const state = read();
      if (!first) return state;
      first = false;
      const { page, ...filters } = (state as UiState).nthu_courses ?? {};
      const sameSemester = filters.menu?.semester === startSemester;
      return {
        ...state,
        nthu_courses: {
          ...filters,
          ...(sameSemester && page ? { page } : {}),
          menu: { ...filters.menu, semester: startSemester },
        },
      };
    };
  }

  return router;
};
