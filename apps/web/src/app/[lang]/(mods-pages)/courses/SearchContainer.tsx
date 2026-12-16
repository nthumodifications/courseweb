import {
  useStats,
  useInfiniteHits,
  useInstantSearch,
  useSearchBox,
} from "react-instantsearch";
import { createInfiniteHitsSessionStorageCache } from "instantsearch.js/es/lib/infiniteHitsCache";
import useDictionary from "@/dictionaries/useDictionary";
import CourseListItem from "@/components/Courses/CourseListItem";
import { useEffect, useRef, memo, useMemo } from "react";
import CourseListItemSkeleton from "../../../../components/Courses/CourseListItemSkeleton";
import {
  Button,
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
  EmptyState,
  ErrorState,
  ScrollArea,
  Skeleton,
  cn,
} from "@courseweb/ui";
import { Calendar } from "lucide-react";
import CourseSidePanel from "./CourseSidePanel";
import SearchBox from "@/components/SearchBox/SearchBox";
import SemesterSelector from "./SemesterSelector";
import useCustomMenu from "@/app/[lang]/(mods-pages)/courses/useCustomMenu";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { MinimalCourse } from "@/types/courses";
import { trackEvent } from "@/lib/analytics";
import SearchDegradationBanner from "@/components/Search/SearchDegradationBanner";
import LocalSearchLifecycle from "@/components/Search/LocalSearchLifecycle";
import type { ResilientSearchClient } from "@/lib/search-client";
import { useCourseTextHits } from "@/hooks/useCourseTextHits";
import type { CourseSyllabusView } from "@/config/supabase";
import { SearchResultCount } from "@/components/Search/SearchResultCount";
import { useDefaultSemesterId } from "@/hooks/useSemesters";
import { useMediaQuery } from "usehooks-ts";
import CourseSearchViewSwitch, {
  useCourseSearchView,
} from "./CourseSearchViewSwitch";
import FilterBar from "./FilterBar";
import ResetFiltersButton from "./ResetFiltersButton";
import {
  hasCourseSearchRefinements,
  type CourseSearchView,
} from "./courseSearchView";
import { CourseGridCard, CourseResultsTable } from "./CourseResultViews";

type SearchClient = ResilientSearchClient;
type InfiniteHitsCache = ReturnType<
  typeof createInfiniteHitsSessionStorageCache
>;
type CourseInfiniteHitsOptions = NonNullable<
  Parameters<typeof useInfiniteHits<CourseSyllabusView>>[0]
>;
type CourseInfiniteHitsCache = NonNullable<CourseInfiniteHitsOptions["cache"]>;

const Hit = memo(({ hit }: { hit: CourseSyllabusView }) => (
  <CourseListItem course={hit} syllabusFullWidth />
));
Hit.displayName = "Hit";

type InfiniteHitsProps = Omit<CourseInfiniteHitsOptions, "cache"> & {
  cache?: InfiniteHitsCache;
  searchClient: SearchClient;
  view: CourseSearchView;
  /** Scroll inside the list on phones too, for a fixed-height host such as a dialog. */
  contained?: boolean;
};

const GridSkeleton = () => (
  <div className="flex h-full min-w-0 flex-col gap-2 rounded-lg border border-border bg-card p-4">
    <Skeleton className="h-4 w-24" />
    <Skeleton className="h-5 w-3/4" />
    <Skeleton className="h-3 w-1/2" />
    <Skeleton className="h-3 w-full" />
    <div className="mt-auto flex gap-1 pt-2">
      <Skeleton className="h-6 w-12" />
      <Skeleton className="h-6 w-12" />
    </div>
  </div>
);

export function InfiniteHits({
  searchClient,
  cache,
  view,
  contained = false,
  ...props
}: InfiniteHitsProps) {
  const dict = useDictionary();
  const { hits, isLastPage, showMore } = useCourseTextHits(searchClient, {
    showPrevious: false,
    cache: cache as CourseInfiniteHitsCache | undefined,
    ...props,
  });
  const { status, refresh } = useInstantSearch();
  const isMdUp = useMediaQuery("(min-width: 768px)");
  const sentinelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const isLoading = status === "loading" || status === "stalled";
  // On the /courses page phones scroll the window; a dialog locks the window,
  // so the list has to be its own scroll container there.
  const scrollsInside = isMdUp || contained;

  useEffect(() => {
    if (!sentinelRef.current || isLastPage) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) showMore();
      },
      {
        root: scrollsInside ? scrollRef.current : null,
        rootMargin: "200px",
      },
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [isLastPage, scrollsInside, showMore]);

  const scrollClassName = scrollsInside
    ? view === "table"
      ? "min-h-0 flex-1 overflow-auto"
      : "min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
    : "overflow-visible";

  return (
    <div
      ref={scrollRef}
      className={cn(
        "relative min-w-0",
        scrollClassName,
        status !== "idle" ? "opacity-80" : "",
      )}
    >
      {view === "table" ? (
        <CourseResultsTable courses={hits} loadingRows={isLoading ? 3 : 0} />
      ) : view === "grid" ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-stretch gap-2 py-2">
          {hits.map((hit) => (
            <CourseGridCard key={hit.objectID} course={hit} />
          ))}
          {isLoading &&
            Array.from({ length: 3 }, (_, index) => (
              <GridSkeleton key={`loading-${index}`} />
            ))}
        </div>
      ) : (
        // Rows start 12px in, where the text inside the search field starts.
        <div className="divide-y divide-border px-3">
          {hits.map((hit) => (
            <div key={hit.objectID} className="min-w-0">
              <Hit hit={hit} />
            </div>
          ))}
          {isLoading && (
            <>
              <CourseListItemSkeleton />
              <CourseListItemSkeleton />
              <CourseListItemSkeleton />
            </>
          )}
        </div>
      )}

      <div ref={sentinelRef} className="h-4" />

      {status === "error" && (
        <div className="px-2 py-4">
          <ErrorState
            title={dict.common.load_error}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => void searchClient.retry().then(() => refresh())}
              >
                {dict.common.try_again}
              </Button>
            }
          />
        </div>
      )}

      {status === "idle" && hits.length === 0 && (
        <div className="px-2 py-4">
          <EmptyState title={dict.course.search.no_results} />
        </div>
      )}

      {isLastPage && hits.length > 0 && status === "idle" && (
        <div className="px-2 py-4 text-sm text-muted-foreground">
          {dict.course.search.no_more_results}
        </div>
      )}
    </div>
  );
}

const collectCourseFilters = (
  refinementList: Record<string, string[]> | undefined,
  toggle: Record<string, boolean> | undefined,
): Record<string, string[]> => {
  const filters: Record<string, string[]> = {};
  for (const [key, values] of Object.entries(refinementList ?? {})) {
    if (Array.isArray(values) && values.length > 0) {
      filters[key] = [...values].sort((a, b) => a.localeCompare(b));
    }
  }
  for (const [key, enabled] of Object.entries(toggle ?? {})) {
    if (enabled) filters[`toggle_${key}`] = ["true"];
  }
  return filters;
};

const emitCourseFilterDiffs = (
  previousFilters: Record<string, string[]>,
  currentFilters: Record<string, string[]>,
  activeFilterCount: number,
  semester: string,
) => {
  const allKeys = new Set([
    ...Object.keys(previousFilters),
    ...Object.keys(currentFilters),
  ]);
  for (const key of allKeys) {
    const prevList = previousFilters[key] ?? [];
    const nextList = currentFilters[key] ?? [];
    if (prevList.join("|") === nextList.join("|")) continue;
    const added = nextList.filter((item) => !prevList.includes(item));
    const removed = prevList.filter((item) => !nextList.includes(item));
    if (added.length > 0) {
      trackEvent("course_filter_change", {
        filter_type: key,
        filter_value: added.join(","),
        action: "apply",
        active_filter_count: activeFilterCount,
        semester,
        search_scope: "courses",
      });
    } else if (removed.length > 0) {
      trackEvent("course_filter_change", {
        filter_type: key,
        filter_value: removed.join(","),
        action: nextList.length === 0 ? "clear" : "remove",
        active_filter_count: activeFilterCount,
        semester,
        search_scope: "courses",
      });
    }
  }
};

const SearchContainer = memo(
  ({
    searchClient,
    sessionStorageCache,
    contained = false,
  }: {
    searchClient: SearchClient;
    sessionStorageCache: InfiniteHitsCache;
    contained?: boolean;
  }) => {
    const dict = useDictionary();
    const defaultSemester = useDefaultSemesterId();
    const { nbHits, processingTimeMS } = useStats();
    const { status, indexUiState } = useInstantSearch();
    const hasFilters = hasCourseSearchRefinements(indexUiState);
    const { query } = useSearchBox();
    const lastTrackedSearchRef = useRef<string>("");
    const { view, setView } = useCourseSearchView();

    const { items } = useCustomMenu({ attribute: "semester" });
    const semester = useMemo(
      () => items.find((item) => item.isRefined)?.value ?? defaultSemester,
      [defaultSemester, items],
    );
    const { getSemesterCourses } = useUserTimetable();
    const courses = getSemesterCourses(semester);

    const activeFilterCount = useMemo(() => {
      const refinementCount = Object.values(
        indexUiState.refinementList ?? {},
      ).reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
      const toggleCount = Object.values(indexUiState.toggle ?? {}).filter(
        Boolean,
      ).length;
      return refinementCount + toggleCount;
    }, [indexUiState.refinementList, indexUiState.toggle]);

    const lastTrackedFiltersRef = useRef<Record<string, string[]>>({});

    useEffect(() => {
      const currentFilters = collectCourseFilters(
        indexUiState.refinementList,
        indexUiState.toggle,
      );
      emitCourseFilterDiffs(
        lastTrackedFiltersRef.current,
        currentFilters,
        activeFilterCount,
        semester,
      );
      lastTrackedFiltersRef.current = currentFilters;
    }, [
      activeFilterCount,
      indexUiState.refinementList,
      indexUiState.toggle,
      semester,
    ]);

    useEffect(() => {
      const trimmed = query.trim();
      if (!trimmed || status !== "idle") return;
      const signature = `${semester}|${trimmed}|${activeFilterCount}|${nbHits}`;
      if (signature === lastTrackedSearchRef.current) return;
      const timer = window.setTimeout(() => {
        lastTrackedSearchRef.current = signature;
        trackEvent("search", {
          search_term: trimmed,
          search_scope: "courses",
          results_count: nbHits,
          has_results: nbHits > 0,
          semester,
          active_filter_count: activeFilterCount,
        });
      }, 600);
      return () => window.clearTimeout(timer);
    }, [activeFilterCount, nbHits, query, semester, status]);

    const handleViewChange = (nextView: typeof view) => {
      setView(nextView);
      trackEvent("course_view_mode_change", {
        view_mode: nextView,
        search_scope: "courses",
      });
    };

    return (
      <div
        className={cn(
          "flex min-h-0 min-w-0 w-full md:h-full",
          contained && "h-full",
        )}
      >
        <LocalSearchLifecycle searchClient={searchClient} semester={semester} />

        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col gap-2 px-2 md:h-full",
            contained && "h-full",
          )}
        >
          <div className="flex min-w-0 w-full flex-wrap items-center gap-1 sm:flex-nowrap">
            <div className="order-1 shrink-0">
              <SemesterSelector />
            </div>
            <div className="order-1 flex-1 sm:hidden" aria-hidden="true" />
            <div className="order-3 flex min-w-0 basis-full items-center gap-1 sm:order-2 sm:flex-1 sm:basis-auto">
              <div className="min-w-0 flex-1">
                <SearchBox
                  placeholder={dict.course.list.search_placeholder}
                  autoFocus
                  filled
                />
              </div>
              <CourseSearchViewSwitch
                view={view}
                onViewChange={handleViewChange}
              />
            </div>
            <div className="order-2 shrink-0 sm:order-3 @[62rem]/courses:hidden">
              <Drawer>
                <DrawerTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10"
                    aria-label={dict.a11y.calendar}
                  >
                    <Calendar className="h-4 w-4" />
                  </Button>
                </DrawerTrigger>
                <DrawerContent className="h-[85dvh] max-h-[85dvh]">
                  <DrawerTitle className="sr-only">
                    {dict.a11y.calendar}
                  </DrawerTitle>
                  <div className="min-h-0 flex-1 p-2">
                    <ScrollArea className="h-full w-full overflow-auto">
                      <CourseSidePanel />
                    </ScrollArea>
                  </div>
                </DrawerContent>
              </Drawer>
            </div>
          </div>
          <div className="shrink-0">
            <FilterBar selectedCourses={courses as MinimalCourse[]} />
          </div>
          {/* The reset sits on the count row so it never wraps the chip
              row onto a second line. */}
          {/* Status lives in this row (never above the search) so the
              search bar never moves. */}
          <div className="flex h-8 shrink-0 items-center justify-between gap-2 pl-3 text-muted-foreground">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0">
                <SearchResultCount
                  status={status}
                  nbHits={nbHits}
                  processingTimeMS={processingTimeMS}
                />
              </span>
              <SearchDegradationBanner searchClient={searchClient} inline />
            </div>
            {hasFilters && (
              <ResetFiltersButton
                showLabel
                className="text-muted-foreground hover:text-foreground"
              />
            )}
          </div>
          <InfiniteHits
            showPrevious={false}
            cache={sessionStorageCache}
            searchClient={searchClient}
            view={view}
            contained={contained}
          />
        </div>
      </div>
    );
  },
);

SearchContainer.displayName = "SearchContainer";
export default SearchContainer;
