import { enrolledCourses } from "@/helpers/timetableVisibility";
import { createInfiniteHitsSessionStorageCache } from "instantsearch.js/es/lib/infiniteHitsCache";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@courseweb/ui";
import { useMediaQuery } from "usehooks-ts";
import { useMemo } from "react";
import { ScrollArea } from "@courseweb/ui";
import { Badge } from "@courseweb/ui";
import { InstantSearch, useCurrentRefinements } from "react-instantsearch";
import { Calendar, FilterIcon } from "lucide-react";

const sessionStorageCache = createInfiniteHitsSessionStorageCache();

import { Separator } from "@courseweb/ui";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@courseweb/ui";
import { Button } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import PlannerFilters from "./PlannerFilters";
import SearchContainer from "./PlannerSearchContainer";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { MinimalCourse } from "@/types/courses";
import { ItemDocType } from "@/app/[lang]/(mods-pages)/student/planner/rxdb";
import { useSettings } from "@/hooks/contexts/settings";
import ResetFiltersButton from "../../../courses/ResetFiltersButton";
import SearchBox from "@/components/SearchBox/SearchBox";
import { createResilientSearchClient } from "@/lib/search-client";
import {
  useLocalizedZhData,
  useLocalizedZhQuery,
} from "@/hooks/useLocalizedZh";
import { useDefaultSemesterId } from "@/hooks/useSemesters";

type CourseSearchContainerProps = {
  onAdd: (course: MinimalCourse, keepSemester?: boolean) => void;
  onRemove: (course: MinimalCourse) => void;
  items: ItemDocType[];
};

/**
 * Shared "courses you've taken" content: lets the user quickly add courses
 * they've already scheduled in other semesters that aren't in the current
 * folder yet. Used for both the desktop split panel and the mobile drawer so
 * mobile no longer shows a placeholder stub.
 */
const TakenCoursesPanel = ({
  items,
  onAdd,
}: {
  items: ItemDocType[];
  onAdd: (course: MinimalCourse, keepSemester?: boolean) => void;
}) => {
  const dict = useDictionary();
  const { courses, preferences, getSemesterCourses } = useUserTimetable();

  return (
    <div className="p-4">
      {Object.keys(courses).length > 0 ? (
        Object.keys(courses).map((sem) => {
          const semester = enrolledCourses(
            getSemesterCourses(sem),
            preferences,
          );
          const addableCourses = semester
            .filter(
              (course) => !items.some((item) => item.raw_id === course.raw_id),
            )
            .map((course) => {
              // if course name matches, mark as similar found
              const isSimilar = items.some(
                (item) =>
                  item.title === course.name_zh ||
                  item.id === course.raw_id.slice(5),
              );
              return {
                ...course,
                isSimilar,
              };
            });

          return addableCourses.length > 0 ? (
            <div key={sem} className="mb-6">
              <h2 className="text-lg font-bold mb-3 flex items-center">
                <Calendar className="h-4 w-4 mr-2" />
                {dict.course.refine.semester} {sem}
              </h2>
              <div className="space-y-3">
                {addableCourses.map((course) => (
                  <div
                    key={course.raw_id}
                    className="p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex justify-between items-center">
                      <div>
                        <p className="font-medium">{course.name_zh}</p>
                        <div className="flex items-center mt-1 text-sm text-muted-foreground">
                          <span className="mr-2">{course.raw_id.slice(5)}</span>
                          {course.credits && (
                            <span className="bg-muted px-2 py-1 rounded text-xs">
                              {course.credits} {dict.course.credits}
                            </span>
                          )}
                          {course.isSimilar && (
                            <span className="bg-yellow-100 dark:bg-yellow-800 px-2 py-1 rounded text-xs ml-2">
                              {dict.planner.coursePicker.similarCourse}
                            </span>
                          )}
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onAdd(course as MinimalCourse, true)}
                      >
                        {dict.course.item.add_to_semester}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null;
        })
      ) : (
        <div className="flex flex-col items-center justify-center h-48 text-muted-foreground">
          <p className="text-center">
            {dict.planner.coursePicker.noCoursesAvailable}
          </p>
        </div>
      )}
    </div>
  );
};

/**
 * Number of InstantSearch refinements currently active. The `semester` menu is
 * excluded since it always has a value selected (it's a required selector,
 * not an optional filter).
 */
const useActiveFilterCount = () => {
  const { items } = useCurrentRefinements();
  return items
    .filter((item) => item.attribute !== "semester")
    .reduce((sum, item) => sum + item.refinements.length, 0);
};

/**
 * Mobile filter trigger button, with a numeric badge showing how many
 * filters are currently active. The count is folded into the aria-label too
 * so screen reader users get the same information as the visible badge.
 */
const FilterDrawerTrigger = () => {
  const dict = useDictionary();
  const activeFilterCount = useActiveFilterCount();
  const label =
    activeFilterCount > 0
      ? `${dict.planner.coursePicker.filters} (${activeFilterCount})`
      : dict.planner.coursePicker.filters;

  return (
    <Button
      variant="ghost"
      size="icon"
      className="relative h-11 w-11"
      aria-label={label}
      title={label}
    >
      <FilterIcon size="16" />
      {activeFilterCount > 0 && (
        <Badge
          variant="default"
          className="absolute -top-1 -right-1 h-5 min-w-5 px-1 flex items-center justify-center rounded-full text-[10px] leading-none pointer-events-none"
        >
          {activeFilterCount}
        </Badge>
      )}
    </Button>
  );
};

const CourseSearchContainer = (props: CourseSearchContainerProps) => {
  const dict = useDictionary();
  const defaultSemester = useDefaultSemesterId();
  const { language } = useSettings();
  const localizeQuery = useLocalizedZhQuery();
  const localizeSearchText = useLocalizedZhData();
  const searchClient = useMemo(
    () =>
      createResilientSearchClient({
        localQueryTransform: localizeQuery,
        localSearchTextTransform: localizeSearchText,
      }),
    [localizeQuery, localizeSearchText],
  );
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  return (
    <InstantSearch
      searchClient={searchClient}
      indexName="nthu_courses"
      initialUiState={{
        nthu_courses: {
          menu: {
            semester: defaultSemester,
          },
        },
      }}
      // This InstantSearch instance only powers the in-dialog course picker
      // (no dedicated URL/route of its own), unlike the main `/courses` page
      // search which relies on `routing` for shareable deep links. Leaving
      // routing on here just pushed a new browser-history entry on every
      // keystroke/refinement, making the back button unusable after a
      // search. Disabled since no deep-linking feature depends on it.
      routing={false}
    >
      <div className="flex flex-col h-full max-h-[90dvh] gap-4 md:gap-6">
        <div className="">
          <div className="flex items-center">
            <SearchBox
              placeholder={dict.course.list.search_placeholder}
              autoFocus
            />
            <Separator orientation="vertical" className="h-full" />
            <div className="md:hidden">
              <Drawer>
                <DrawerTrigger asChild>
                  <FilterDrawerTrigger />
                </DrawerTrigger>
                <DrawerContent>
                  <DrawerTitle className="sr-only">
                    {dict.planner.coursePicker.filters}
                  </DrawerTitle>
                  <ScrollArea className="w-full max-h-[90vh] overflow-auto">
                    <div className="flex flex-row justify-end px-4 py-2 w-full">
                      <ResetFiltersButton />
                    </div>
                    <PlannerFilters lang={language} />
                  </ScrollArea>
                </DrawerContent>
              </Drawer>
            </div>
            <Separator orientation="vertical" className="h-full" />
            <div className="md:hidden">
              <Drawer>
                <DrawerTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11"
                    aria-label={dict.planner.coursePicker.takenCourses}
                    title={dict.planner.coursePicker.takenCourses}
                  >
                    <Calendar size="16" />
                  </Button>
                </DrawerTrigger>
                <DrawerContent>
                  <DrawerTitle className="sr-only">
                    {dict.planner.coursePicker.takenCourses}
                  </DrawerTitle>
                  <ScrollArea className="w-full max-h-[80vh] overflow-auto p-2">
                    <TakenCoursesPanel
                      items={props.items}
                      onAdd={props.onAdd}
                    />
                  </ScrollArea>
                </DrawerContent>
              </Drawer>
            </div>
          </div>
        </div>

        <ResizablePanelGroup direction="horizontal" className="h-full w-full">
          <ResizablePanel className="flex gap-4">
            <SearchContainer
              searchClient={searchClient}
              sessionStorageCache={sessionStorageCache}
              onAdd={props.onAdd}
              onRemove={props.onRemove}
              items={props.items}
            />
          </ResizablePanel>

          <ResizableHandle className="hidden md:block outline-none self-center px-[2px] h-48 mx-4 my-6 rounded-full bg-muted" />

          <ResizablePanel
            collapsible={true}
            collapsedSize={0}
            minSize={30}
            defaultSize={isDesktop ? 30 : 0}
            className="hidden md:block"
          >
            <ScrollArea className="w-full max-h-[80vh] overflow-auto p-2">
              <TakenCoursesPanel items={props.items} onAdd={props.onAdd} />
            </ScrollArea>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </InstantSearch>
  );
};

export default CourseSearchContainer;
