import { CalendarSources } from "./SubscriptionDialog";
import {
  Square,
  ChevronLeft,
  ChevronRight,
  Columns4,
  Grid3x3,
  Plus,
  Rows2,
} from "lucide-react";
import { shortcutAllowed } from "./calendarLayout";
import { EventSearch, SourceStatus, useCalendarRange } from "./CalendarRange";
import {
  isTaipeiToday,
  isSameTaipeiMonth,
  startOfTaipeiDay,
  endOfTaipeiDay,
} from "@/helpers/dates";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Tabs, TabsList, TabsTrigger, toast } from "@courseweb/ui";
import { useSearchParams } from "react-router-dom";

import {
  CalendarEvent,
  CalendarEventInternal,
  TimetableSyncRequest,
} from "./calendar.types";
import { useCalendar } from "./calendar_hook";
import { AddEventButton } from "./AddEventButton";
import {
  addTaipeiDays,
  addTaipeiMonths,
  fromTaipeiDateKey,
  getTaipeiDateKey,
  getTaipeiMonthForDisplay,
  getTaipeiWeek,
} from "@/helpers/dates";
import { CalendarDateSelector } from "@/components/Calendar/CalendarDateSelector";
import { CalendarWeekContainer } from "./CalendarWeekContainer";
import { CalendarMonthContainer } from "./CalendarMonthContainer";
import { timetableToCalendarEvent } from "./timetableToCalendarEvent";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { createTimetableFromCourses } from "@/helpers/timetable";
import { MinimalCourse } from "@/types/courses";
import { ErrorBoundary } from "react-error-boundary";
import { useSettings } from "@/hooks/contexts/settings";
import { useSwipeable } from "react-swipeable";
import { useRxCollection } from "rxdb-hooks";
import { TimetableSyncDocType } from "@/config/rxdb";
import CalendarTimetableSyncDialog from "./CalendarTimetableSyncDialog";
import { toPrettySemester } from "@/helpers/semester";
import { semesterInfo } from "@courseweb/shared";
import { useHeaderPortal } from "@/components/Portal/HeaderPortal";
import UpcomingEvents from "./UpcomingEvents";
import useDictionary from "@/dictionaries/useDictionary";
import type { OverlayEntry } from "./OthersTimetablePanel";
import {
  getTimetableSyncSemesters,
  reconcileTimetableEvents,
} from "./timetableReconcile";
import { filterHiddenCourses } from "@/helpers/timetableVisibility";
import {
  getCalendarDeepLinkRequest,
  getCalendarTransition,
  isCalendarNavigationNoop,
  parseCalendarDeepLink,
  shouldResetCalendarToOrigin,
  type CalendarDisplayMode,
} from "./deep-link";
import { hasDeepLinkRequestChanged } from "@/lib/deep-links/deep-link";

type TimetableSyncPrompt = TimetableSyncRequest & {
  deletionCount: number;
};

const CalendarError = ({
  error,
  resetErrorBoundary,
}: {
  error: Error;
  resetErrorBoundary: () => void;
}) => {
  const dict = useDictionary();

  return (
    <div className="text-destructive">
      {dict.common.error}: {error.message}
    </div>
  );
};

const Calendar = ({
  overlays = [],
  tools,
}: {
  overlays?: OverlayEntry[];
  tools?: React.ReactNode;
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLink = parseCalendarDeepLink(searchParams);
  const origin = window.matchMedia("(max-width: 767px)").matches
    ? "day"
    : "week";
  const [displayMode, setDisplayMode] = useState<CalendarDisplayMode>(
    deepLink.view ?? origin,
  );
  const [displayDates, setDisplayDates] = useState<Date[]>(
    () =>
      getCalendarTransition(
        displayMode,
        deepLink.date ? fromTaipeiDateKey(deepLink.date) : new Date(),
        getTaipeiWeek(new Date()),
      ).displayDates,
  );
  const [focusTime, focus] = useState<Date>();
  const range = useCalendarRange(displayDates);
  const center = displayDates[Math.floor(displayDates.length / 2)];
  const selectedDate = deepLink.date
    ? fromTaipeiDateKey(deepLink.date)
    : displayDates.some((d) => isTaipeiToday(d))
      ? new Date()
      : center;
  const isCurrent =
    displayMode === "month"
      ? isSameTaipeiMonth(center, new Date())
      : displayDates.some((d) => isTaipeiToday(d));
  const {
    addEvent,
    displayContainer,
    persistedEvents,
    eventSyncReady,
    HOUR_HEIGHT,
    removeEvents,
    timetableSyncReady,
  } = useCalendar();
  const {
    courses,
    colorMap,
    getSemesterCourses,
    preferences,
    error: coursesError,
    isLoading: coursesLoading,
    timetableDataReady,
  } = useUserTimetable();
  const { language } = useSettings();
  const dict = useDictionary();

  // Get the portal functions
  const { setPortalContent, clearPortalContent } = useHeaderPortal();

  const updateCalendarUrl = useCallback(
    (date: Date, mode: CalendarDisplayMode) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set("date", getTaipeiDateKey(date));
          next.set("view", mode);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setDate = useCallback(
    (date: Date, mode: CalendarDisplayMode = displayMode, syncUrl = true) => {
      if (mode === "upcoming") {
        updateCalendarUrl(date, "day");
        return;
      }
      focus(undefined);
      setDisplayDates(getCalendarTransition(mode, date, []).displayDates);
      if (syncUrl) updateCalendarUrl(date, mode);
    },
    [displayMode, updateCalendarUrl],
  );

  // When component mounts or displayDates change, update the header content
  useEffect(() => {
    const centerDate = displayDates[Math.floor(displayDates.length / 2)];

    // Create the portal content with tabs included
    const content = (
      <div className="md:w-full flex flex-row items-center justify-between gap-2">
        <div className="flex align-middle gap-2">
          <Button
            variant="ghost"
            onClick={moveBackward}
            size="icon"
            disabled={displayMode === "upcoming"}
            className="hidden md:inline-flex"
            aria-label={dict.calendar.accessibility.previous_period}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <CalendarDateSelector
            date={centerDate}
            dates={displayDates}
            mode={displayMode}
            setDate={setDate}
          />
          <Button
            variant="ghost"
            onClick={moveForward}
            size="icon"
            disabled={displayMode === "upcoming"}
            className="hidden md:inline-flex"
            aria-label={dict.calendar.accessibility.next_period}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>

        <div className="flex items-center">
          <CalendarSources dates={displayDates} />
          <Tabs
            defaultValue={displayMode}
            value={displayMode}
            onValueChange={(v) =>
              handleSwitchMode(v as CalendarDisplayMode, selectedDate)
            }
            className="mr-2"
          >
            <TabsList className="h-8">
              <TabsTrigger
                value="upcoming"
                className="h-7 px-1.5 sm:px-2"
                aria-label={dict.calendar.accessibility.view_upcoming}
              >
                <Rows2 className="h-4 w-4" aria-hidden="true" />
              </TabsTrigger>
              <TabsTrigger
                value="day"
                className="h-7 px-1.5 sm:px-2"
                aria-label={dict.calendar.day}
              >
                <Square className="size-4" aria-hidden />
              </TabsTrigger>
              <TabsTrigger
                value="week"
                className="h-7 px-1.5 sm:px-2"
                aria-label={dict.calendar.accessibility.view_week}
              >
                <Columns4 className="h-4 w-4" aria-hidden="true" />
              </TabsTrigger>
              <TabsTrigger
                value="month"
                className="h-7 px-1.5 sm:px-2"
                aria-label={dict.calendar.accessibility.view_month}
              >
                <Grid3x3 className="h-4 w-4" aria-hidden="true" />
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <Button
            variant={isCurrent ? "secondary" : "outline"}
            size="sm"
            onClick={backToToday}
            className="hidden h-8 md:inline-flex"
            aria-pressed={isCurrent}
            aria-label={dict.calendar.accessibility.today}
          >
            {dict.today.upcoming.today}
          </Button>
        </div>
      </div>
    );

    // Set the portal content
    setPortalContent(content);

    // Clean up when unmounting
    return () => {
      clearPortalContent();
    };
  }, [displayDates, setDate, displayMode, language, deepLink.date]); // Added displayMode as dependency

  const move = (direction: number) => {
    if (isCalendarNavigationNoop(displayMode)) return;
    setDate(
      displayMode === "month"
        ? addTaipeiMonths(center, direction)
        : addTaipeiDays(center, direction * displayDates.length),
    );
  };
  const moveBackward = () => move(-1);
  const moveForward = () => move(1);
  const backToToday = () =>
    handleSwitchMode(
      displayMode === "upcoming" ? "day" : displayMode,
      new Date(),
    );

  const handleSwitchMode = (
    mode: CalendarDisplayMode,
    anchorDate?: Date,
    syncUrl = true,
  ) => {
    focus(undefined);
    const transition = getCalendarTransition(mode, anchorDate, displayDates);
    setDisplayMode(mode);
    setDisplayDates(transition.displayDates);
    if (syncUrl) {
      updateCalendarUrl(transition.urlDate, mode);
    }
  };

  const lastAppliedDeepLink = useRef<string | null>(null);
  useEffect(() => {
    const request = getCalendarDeepLinkRequest(deepLink);
    const previousRequest = lastAppliedDeepLink.current;
    if (!hasDeepLinkRequestChanged(lastAppliedDeepLink.current, request)) {
      return;
    }
    lastAppliedDeepLink.current = request;
    if (!deepLink.date && !deepLink.view) {
      if (shouldResetCalendarToOrigin(previousRequest, request)) {
        setDisplayMode(origin);
        setDisplayDates(
          getCalendarTransition(origin, new Date(), []).displayDates,
        );
      }
      return;
    }

    if (
      deepLink.view === displayMode &&
      deepLink.date &&
      displayDates.some((d) => getTaipeiDateKey(d) === deepLink.date)
    )
      return;
    handleSwitchMode(
      deepLink.view ?? displayMode,
      deepLink.date ? fromTaipeiDateKey(deepLink.date) : new Date(),
      false,
    );
  }, [deepLink.date, deepLink.view, displayMode]);

  const handleAddEvent = (data: CalendarEvent) => {
    return addEvent(data);
  };

  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (!shortcutAllowed(e) || document.querySelector('[role="dialog"]'))
        return;
      const key = e.key.toLowerCase();
      if (e.key === "ArrowUp") {
        e.preventDefault();
        displayContainer.current?.scrollBy(0, -HOUR_HEIGHT);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        displayContainer.current?.scrollBy(0, HOUR_HEIGHT);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        moveBackward();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        moveForward();
      } else if (key === "t") {
        e.preventDefault();
        backToToday();
      } else if (key === "w") {
        e.preventDefault();
        handleSwitchMode("week", selectedDate);
      } else if (key === "m") {
        e.preventDefault();
        handleSwitchMode("month", selectedDate);
      } else if (key === "d") {
        e.preventDefault();
        handleSwitchMode("day", selectedDate);
      }
    };

    window.addEventListener("keydown", handleKeyPress);
    return () => window.removeEventListener("keydown", handleKeyPress);
  });
  const handlers = useSwipeable({
    onSwipedLeft: (eventData) => {
      moveForward();
    },
    onSwipedRight: (eventData) => {
      moveBackward();
    },
  });

  const timetableSync = useRxCollection<TimetableSyncDocType>("timetablesync");

  const [availableSync, setAvailableSync] = useState<TimetableSyncPrompt[]>([]);
  const applyingSyncRef = useRef(false);

  const getCurrentTimetable = (semester: string) =>
    createTimetableFromCourses(
      filterHiddenCourses(
        getSemesterCourses(semester),
        preferences.hiddenCourses,
      ) as MinimalCourse[],
      colorMap,
    );

  /**
   * useUserTimetable retains cached course data while its current-user query
   * settles. Do not treat a partially materialized semester as an empty one:
   * that would make reconciliation delete another user's generated events.
   */
  const isTimetableDataSettled = () => {
    if (coursesError || !timetableDataReady) return false;
    return Object.entries(courses).every(([semester, courseIds]) => {
      if (!Array.isArray(courseIds)) return false;
      const loadedCourseIds = getSemesterCourses(semester).map(
        (course) => course.raw_id,
      );
      return (
        loadedCourseIds.length === courseIds.length &&
        courseIds.every((courseId) => loadedCourseIds.includes(courseId))
      );
    });
  };

  /**
   * Without semester dates the generator yields no events, which would read as
   * "every course was removed" and offer to delete the whole timetable.
   */
  const canGenerateSemester = (semester: string, slotCount: number) =>
    slotCount === 0 || semesterInfo.some((row) => row.id === semester);

  const persistedEventsForSemester = (semester: string) =>
    persistedEvents.filter((event) => event.courseId?.slice(0, 5) === semester);

  const syncTimetable = async () => {
    if (
      !timetableSync ||
      !timetableSyncReady ||
      !eventSyncReady ||
      coursesLoading ||
      !isTimetableDataSettled()
    )
      return;

    const syncDocuments = await timetableSync.find().exec();
    const syncBySemester = new Map(
      syncDocuments.map((document) => [document.semester, document]),
    );
    const timetableCourses: TimetableSyncPrompt[] = [];
    const semesters = getTimetableSyncSemesters(
      Object.keys(courses),
      syncDocuments,
    );

    for (const semester of semesters) {
      const currentCourses = getCurrentTimetable(semester);
      if (!canGenerateSemester(semester, currentCourses.length)) continue;
      const diff = reconcileTimetableEvents({
        generated: timetableToCalendarEvent(currentCourses, language),
        persisted: persistedEventsForSemester(semester),
        semester,
      });
      const syncData = syncBySemester.get(semester);
      const hasChanges = diff.toUpsert.length > 0 || diff.toDelete.length > 0;

      if (!syncData && currentCourses.length === 0 && !hasChanges) continue;
      if (syncData && !hasChanges) continue;

      timetableCourses.push({
        semester,
        courses: currentCourses,
        reason: syncData ? "modified" : "new",
        deletionCount: diff.toDelete.length,
      });
    }

    setAvailableSync(timetableCourses);
  };

  useEffect(() => {
    if (
      timetableSyncReady &&
      eventSyncReady &&
      !coursesLoading &&
      !coursesError &&
      !applyingSyncRef.current
    ) {
      void syncTimetable();
    }
  }, [
    courses,
    coursesError,
    coursesLoading,
    persistedEvents,
    eventSyncReady,
    timetableSync,
    timetableSyncReady,
  ]);

  const handleSyncAccept = async (
    request: TimetableSyncRequest,
    accept: boolean,
  ) => {
    if (
      !timetableSync ||
      !timetableSyncReady ||
      !eventSyncReady ||
      coursesLoading ||
      !isTimetableDataSettled()
    ) {
      return;
    }

    const currentCourses = getCurrentTimetable(request.semester);
    if (!canGenerateSemester(request.semester, currentCourses.length)) return;
    const currentEvents = timetableToCalendarEvent(currentCourses, language);
    const diff = reconcileTimetableEvents({
      generated: currentEvents,
      persisted: persistedEventsForSemester(request.semester),
      semester: request.semester,
    });

    if (accept) {
      applyingSyncRef.current = true;
      try {
        await removeEvents(diff.toDelete);
        await Promise.all(diff.toUpsert.map((event) => addEvent(event)));
      } catch {
        toast({
          title: dict.common.error,
          description: dict.calendar.sync.failed_description,
        });
        applyingSyncRef.current = false;
        return;
      }
      applyingSyncRef.current = false;
    } else {
      toast({
        title: dict.calendar.sync.cancelled_title.replace(
          "{semester}",
          toPrettySemester(request.semester),
        ),
        description: dict.calendar.sync.cancelled_description,
      });
    }

    // Record the current generated course set only after accepted event writes
    // have completed. The next pass still compares event content, so a
    // dismissed diff remains eligible for a later reconciliation prompt.
    try {
      await timetableSync.upsert({
        semester: request.semester,
        courses: currentCourses.map((c) => c.course.raw_id),
        lastSync: new Date().toISOString(),
      });
    } catch {
      toast({
        title: dict.common.error,
        description: dict.calendar.sync.failed_description,
      });
      return;
    }

    setAvailableSync((s) => s.filter((r) => r.semester != request.semester));
  };

  return (
    <ErrorBoundary FallbackComponent={CalendarError}>
      {availableSync.length > 0 &&
        timetableSyncReady &&
        eventSyncReady &&
        !coursesLoading && (
          <CalendarTimetableSyncDialog
            request={availableSync[0]}
            deletionCount={availableSync[0].deletionCount}
            onSyncAccept={handleSyncAccept}
          />
        )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1 px-2 md:px-1">
          <EventSearch
            events={range.searchEvents}
            jump={(date) => {
              handleSwitchMode("day", date);
              focus(date);
            }}
          />
          {tools}
          <div className="flex min-w-0 flex-1 flex-wrap gap-1">
            <SourceStatus
              sources={[
                ...range.sources,
                {
                  name: dict.today.upcoming.source.class,
                  result: {
                    isError: Boolean(coursesError),
                    isLoading: coursesLoading,
                  },
                },
              ]}
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            className={displayMode === "upcoming" ? "hidden" : "md:hidden"}
            onClick={moveBackward}
            aria-label={dict.calendar.accessibility.previous_period}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            variant={isCurrent ? "secondary" : "outline"}
            size="sm"
            className="md:hidden"
            onClick={backToToday}
          >
            {dict.today.upcoming.today}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={displayMode === "upcoming" ? "hidden" : "md:hidden"}
            onClick={moveForward}
            aria-label={dict.calendar.accessibility.next_period}
          >
            <ChevronRight className="size-4" />
          </Button>
          <AddEventButton
            defaultEvent={
              displayMode === "day"
                ? {
                    allDay: true,
                    start: startOfTaipeiDay(selectedDate),
                    end: endOfTaipeiDay(selectedDate),
                  }
                : undefined
            }
            onEventAdded={handleAddEvent}
          >
            <Button size="sm" aria-label={dict.calendar.add_event}>
              <Plus className="size-4" />
              <span className="hidden md:inline">
                {dict.calendar.add_event}
              </span>
            </Button>
          </AddEventButton>
        </div>
        <div
          className="w-full h-[calc(100dvh-15rem)] min-h-80 md:h-[calc(100dvh-12rem)]"
          {...(displayMode === "month" ? handlers : {})}
          data-calendar-root
          role="region"
          tabIndex={0}
          aria-label={dict.calendar.accessibility.calendar}
          aria-describedby="calendar-keyboard-shortcuts"
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight T W M D"
        >
          <span id="calendar-keyboard-shortcuts" className="sr-only">
            {dict.calendar.accessibility.shortcuts}
          </span>
          {(displayMode === "week" || displayMode === "day") && (
            <CalendarWeekContainer
              displayWeek={displayDates}
              events={range.events}
              focusTime={focusTime}
              overlayEvents={overlays.flatMap((o) =>
                timetableToCalendarEvent(o.timetableData, language).map(
                  (e) =>
                    ({
                      ...e,
                      actualEnd: e.repeat ? new Date(e.repeat.value) : e.end,
                      color: o.color,
                    }) as CalendarEventInternal,
                ),
              )}
            />
          )}
          {displayMode === "month" && (
            <CalendarMonthContainer
              displayMonth={displayDates}
              events={range.events}
              onChangeView={handleSwitchMode}
            />
          )}
          {displayMode === "upcoming" && (
            <div className="h-full px-2">
              <UpcomingEvents />
            </div>
          )}
        </div>
      </div>
    </ErrorBoundary>
  );
};

export default Calendar;
