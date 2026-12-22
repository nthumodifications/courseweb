import { detectPushSupport } from "@/lib/push/push";
import { checkPrompt } from "@/lib/push/reminderPrompt";
import { normalizeTaSlots, type TaSlots } from "@/helpers/taSlots";
import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useCallback,
  createContext,
  useContext,
  useMemo,
  useLayoutEffect,
  useRef,
} from "react";
import { CourseDefinition } from "@/config/supabase";
import { RawCourseID } from "@/types/courses";
import { getDefaultSemester, timetableColors } from "@courseweb/shared";
import { getSemesterFromID } from "@/helpers/courses";
import {
  getUnresolvedCourseIds,
  migrateLegacySemesterCourses,
} from "@/helpers/timetable";
import {
  bucketCount,
  setAnalyticsUserProperties,
  trackEvent,
} from "@/lib/analytics";

import { useQuery } from "@tanstack/react-query";
import useSyncedStorage from "../useSyncedStorage";
import {
  mergeCourseStorage,
  mergeCustomTimetableStorage,
  mergeStringArray,
  normalizeCustomTimetableStorage,
  valuesEqual,
} from "../syncedStorage";
import client from "@/config/api";
import { CustomTimetableItem, CustomTimetableStorage } from "@/types/timetable";
import {
  HiddenCourseMap,
  normalizeCourseFlags,
  pruneCourseFlags,
} from "@/helpers/timetableVisibility";
import { useDefaultSemesterId } from "@/hooks/useSemesters";

export type TimetableFieldKey =
  | "code"
  | "title"
  | "time"
  | "teacher"
  | "venue"
  | "credits";

export const DEFAULT_FIELD_ORDER: TimetableFieldKey[] = [
  "code",
  "title",
  "time",
  "teacher",
  "venue",
  "credits",
];

export type TimetableFontSize = "xs" | "sm" | "base" | "lg";
export type TimetableTitleBehavior = "fit" | "1" | "2";
export type TimetableFontFamily =
  // Chinese-capable options first — slot text is mostly Chinese course names.
  | "system"
  | "tc-sans"
  | "tc-serif"
  // Latin-led options, each still falling back to a Traditional Chinese face.
  | "sans"
  | "serif"
  | "mono"
  | "rounded";

export const TIMETABLE_FONT_SIZE_CLASSES: Record<TimetableFontSize, string> = {
  xs: "text-[10px]",
  sm: "text-xs",
  base: "text-sm",
  lg: "text-base",
};

export const TIMETABLE_FONT_SIZE_PIXELS: Record<TimetableFontSize, number> = {
  xs: 10,
  sm: 12,
  base: 14,
  lg: 16,
};

// Traditional Chinese (Taiwan) system faces. No download: PingFang TC on Apple
// platforms, Microsoft JhengHei on Windows, Noto Sans CJK TC elsewhere.
const TC_SANS =
  '"PingFang TC", "Microsoft JhengHei", "Noto Sans CJK TC", "Noto Sans TC", sans-serif';
const TC_SERIF =
  '"Songti TC", "PMingLiU", "Noto Serif CJK TC", "Noto Serif TC", serif';

export const TIMETABLE_FONT_FAMILIES: Record<TimetableFontFamily, string> = {
  system: `system-ui, ${TC_SANS}`,
  "tc-sans": TC_SANS,
  "tc-serif": TC_SERIF,
  sans: `ui-sans-serif, system-ui, ${TC_SANS}`,
  serif: `ui-serif, Georgia, ${TC_SERIF}`,
  mono: `ui-monospace, SFMono-Regular, Menlo, ${TC_SANS}`,
  rounded: `ui-rounded, "Arial Rounded MT Bold", system-ui, ${TC_SANS}`,
};

export interface TimetableDisplayPreferences {
  language: "app" | "zh" | "en";
  align: "left" | "center" | "right";
  verticalAlign: "top" | "center" | "bottom";
  fontSize: TimetableFontSize;
  titleBehavior: TimetableTitleBehavior;
  fontFamily: TimetableFontFamily;
  display: {
    title: boolean;
    code: boolean;
    time: boolean;
    venue: boolean;
    teacher: boolean;
    credits: boolean;
  };
  fieldOrder: TimetableFieldKey[];
  hiddenCourses: HiddenCourseMap;
  taCourses: Record<string, true>;
  taSlots: TaSlots;
}

export const DEFAULT_TIMETABLE_DISPLAY_PREFERENCES: TimetableDisplayPreferences =
  {
    language: "app",
    align: "center",
    verticalAlign: "top",
    fontSize: "sm",
    titleBehavior: "fit",
    fontFamily: "system",
    display: {
      title: true,
      code: false,
      time: true,
      venue: true,
      teacher: false,
      credits: false,
    },
    fieldOrder: DEFAULT_FIELD_ORDER,
    hiddenCourses: {},
    taCourses: {},
    taSlots: {},
  };

export const normalizeTimetableDisplayPreferences = (
  value: Partial<TimetableDisplayPreferences> | undefined,
): TimetableDisplayPreferences => ({
  ...DEFAULT_TIMETABLE_DISPLAY_PREFERENCES,
  ...value,
  fontSize: value?.fontSize ?? DEFAULT_TIMETABLE_DISPLAY_PREFERENCES.fontSize,
  titleBehavior:
    value?.titleBehavior === "1" || value?.titleBehavior === "2"
      ? value.titleBehavior
      : DEFAULT_TIMETABLE_DISPLAY_PREFERENCES.titleBehavior,
  fontFamily:
    value?.fontFamily ?? DEFAULT_TIMETABLE_DISPLAY_PREFERENCES.fontFamily,
  display: {
    ...DEFAULT_TIMETABLE_DISPLAY_PREFERENCES.display,
    ...value?.display,
  },
  fieldOrder:
    value?.fieldOrder?.filter((field) => DEFAULT_FIELD_ORDER.includes(field))
      .length === DEFAULT_FIELD_ORDER.length
      ? value.fieldOrder
      : DEFAULT_FIELD_ORDER,
  taCourses: normalizeCourseFlags(value?.taCourses),
  taSlots: normalizeTaSlots(value?.taSlots, value?.taCourses ?? {}),
  hiddenCourses: normalizeCourseFlags(value?.hiddenCourses),
});

export type CourseLocalStorage = { [sem: string]: RawCourseID[] };

const LEGACY_SEMESTER_MIGRATED_KEY = "semester_1121_migrated";

const userTimetableContext = createContext<
  ReturnType<typeof useUserTimetableProvider>
>({
  getSemesterCourses: () => [],
  getSemesterUnresolvedCourseIds: () => [],
  timetableDataReady: false,
  timetableSyncError: false,
  timetableSyncStatus: {
    uploading: false,
    uploadFailed: false,
    lastSyncedAt: null,
  },
  customItemsDataReady: false,
  semesterCourses: [],
  timetableTheme: Object.keys(timetableColors)[0],
  currentColors: [],
  userDefinedColors: {},
  courses: {},
  customItems: {},
  semesterCustomItems: [],
  getSemesterCustomItems: () => [],
  setCustomItems: () => {},
  hoverCourse: null,
  setHoverCourse: () => {},
  colorMap: {},
  setCourses: () => {},
  restoreCourses: () => {},
  clearCourses: () => {},
  deleteCourse: () => {},
  setColorMap: () => {},
  addCourse: () => {},
  setTimetableTheme: () => {},
  setUserDefinedColors: () => {},
  setColor: () => {},
  addCustomItem: () => {},
  updateCustomItem: () => {},
  deleteCustomItem: () => {},
  setCustomItemColor: () => {},
  isCourseSelected: () => false,
  isLoading: true,
  isFetchingCourses: false,
  error: null,
  semester: getDefaultSemester().id,
  isCoursesEmpty: true,
  setSemester: () => {},
  preferences: {
    language: "app",
    align: "center",
    verticalAlign: "top",
    fontSize: "sm",
    titleBehavior: "fit",
    fontFamily: "system",
    display: {
      title: true,
      code: false,
      time: true,
      venue: true,
      teacher: false,
      credits: false,
    },
    fieldOrder: DEFAULT_FIELD_ORDER,
    hiddenCourses: {},
    taCourses: {},
    taSlots: {},
  },
  setPreferences: () => {},
  favourites: [],
  setFavourites: () => {},
});

const useUserTimetableProvider = (loadCourse = true) => {
  const defaultSemesterId = useDefaultSemesterId();
  const [
    courses,
    setStoredCourses,
    coursesSyncReady,
    coursesSyncError,
    coursesSyncStatus,
  ] = useSyncedStorage<CourseLocalStorage>("courses", {}, mergeCourseStorage);
  const [hoverCourse, setHoverCourse] = useState<CourseDefinition | null>(null);
  const [colorMap, setColorMap, colorMapSyncReady] = useSyncedStorage<{
    [courseID: string]: string;
  }>("course_color_map", {}); //map from courseID to color
  const [timetableTheme, _setTimetableTheme] = useSyncedStorage<string>(
    "timetable_theme",
    "pastelColors",
  );
  const [userDefinedColors, setUserDefinedColors] = useSyncedStorage<{
    [theme_name: string]: string[];
  }>("user_defined_colors", {});
  const [storedPreferences, setStoredPreferences] =
    useSyncedStorage<TimetableDisplayPreferences>(
      "timetable_display_preferences",
      DEFAULT_TIMETABLE_DISPLAY_PREFERENCES,
    );
  const preferences = useMemo(
    () => normalizeTimetableDisplayPreferences(storedPreferences),
    [storedPreferences],
  );
  useEffect(() => {
    if (!valuesEqual(storedPreferences, preferences)) {
      setStoredPreferences(preferences);
    }
  }, [preferences, setStoredPreferences, storedPreferences]);
  const setCourses = useCallback(
    (
      nextCourses:
        | CourseLocalStorage
        | ((previous: CourseLocalStorage) => CourseLocalStorage),
    ) => {
      setStoredCourses((previousCourses) => {
        const updatedCourses =
          typeof nextCourses === "function"
            ? nextCourses(previousCourses)
            : nextCourses;
        setStoredPreferences((previousPreferences) => {
          const normalized =
            normalizeTimetableDisplayPreferences(previousPreferences);
          const hiddenCourses = pruneCourseFlags(
            normalized.hiddenCourses,
            updatedCourses,
          );
          const taCourses = pruneCourseFlags(
            normalized.taCourses,
            updatedCourses,
          );
          if (
            valuesEqual(taCourses, normalized.taCourses) &&
            valuesEqual(hiddenCourses, normalized.hiddenCourses)
          ) {
            return previousPreferences;
          }
          return {
            ...normalized,
            hiddenCourses,
            taCourses,
            taSlots: normalizeTaSlots(normalized.taSlots, taCourses),
          };
        });
        return updatedCourses;
      });
    },
    [setStoredCourses, setStoredPreferences],
  );
  const setPreferences = useCallback(
    (
      nextPreferences:
        | TimetableDisplayPreferences
        | ((
            previous: TimetableDisplayPreferences,
          ) => TimetableDisplayPreferences),
    ) => {
      setStoredPreferences((previous) => {
        const normalizedPrevious =
          normalizeTimetableDisplayPreferences(previous);
        const nextValue =
          typeof nextPreferences === "function"
            ? nextPreferences(normalizedPrevious)
            : nextPreferences;
        return normalizeTimetableDisplayPreferences(nextValue);
      });
    },
    [setStoredPreferences],
  );
  const [storedCustomItems, setStoredCustomItems, customItemsDataReady] =
    useSyncedStorage<CustomTimetableStorage>(
      "timetable_custom_items",
      {},
      mergeCustomTimetableStorage,
    );
  const customItems = useMemo(
    () => normalizeCustomTimetableStorage(storedCustomItems),
    [storedCustomItems],
  );
  const setCustomItems = useCallback(
    (
      nextItems:
        | CustomTimetableStorage
        | ((previous: CustomTimetableStorage) => CustomTimetableStorage),
    ) => {
      setStoredCustomItems((previous) =>
        normalizeCustomTimetableStorage(
          typeof nextItems === "function"
            ? nextItems(normalizeCustomTimetableStorage(previous))
            : nextItems,
        ),
      );
    },
    [setStoredCustomItems],
  );
  useEffect(() => {
    if (!valuesEqual(storedCustomItems, customItems)) {
      setStoredCustomItems(customItems);
    }
  }, [customItems, setStoredCustomItems, storedCustomItems]);
  const [favourites, setFavourites] = useSyncedStorage<string[]>(
    "course_favourites",
    [],
    mergeStringArray,
  );
  const [semester, setSemesterState] = useState<string>(defaultSemesterId);
  const hasManuallySelectedSemester = useRef(false);
  const setSemester = useCallback((nextSemester: string) => {
    hasManuallySelectedSemester.current = true;
    setSemesterState(nextSemester);
  }, []);
  useEffect(() => {
    if (!hasManuallySelectedSemester.current) {
      setSemesterState(defaultSemesterId);
    }
  }, [defaultSemesterId]);
  const setTimetableTheme = useCallback(
    (theme: string) => {
      //if theme updated, remap colors and override all
      const newColors =
        timetableColors[theme] ??
        timetableColors[Object.keys(timetableColors)[0]];
      const newColorMap: { [courseID: string]: string } = {};

      const coursesCopy = { ...courses };

      // Persist the selection even before a course has been added. The
      // settings row is also responsible for healing the old default key.
      _setTimetableTheme(theme);
      if (theme !== timetableTheme) {
        trackEvent("timetable_customize", {
          setting_name: "theme",
          setting_value: theme,
        });
      }

      // Check and confirm if coursesCopy is traversable
      if (Object.keys(coursesCopy).length === 0) return;
      if (Object.keys(coursesCopy).some((sem) => sem.length !== 5)) return;
      if (
        Object.keys(coursesCopy).some((sem) => !Array.isArray(coursesCopy[sem]))
      )
        return;

      Object.keys(coursesCopy).forEach((sem) => {
        (coursesCopy[sem] ?? []).forEach((courseID, i) => {
          newColorMap[courseID] = newColors[i % newColors.length];
        });
      });
      setColorMap((colorMap) => ({ ...colorMap, ...newColorMap }));
      setUserDefinedColors({});
    },
    [courses],
  );

  //fix timetableTheme if it is not in timetableColors
  useLayoutEffect(() => {
    if (typeof window == "undefined") return;
    const themes = [
      ...Object.keys(timetableColors),
      ...Object.keys(userDefinedColors),
    ];
    if (!themes.includes(timetableTheme)) {
      setTimetableTheme(themes[0]);
    }
  }, [timetableTheme, Object.keys(userDefinedColors).length]);

  const {
    data: user_courses_data = [],
    error,
    isLoading,
    isFetching,
  } = useQuery({
    queryKey: [
      "courses",
      Object.values(courses)
        .flat()
        .sort((left, right) => left.localeCompare(right)),
    ],
    queryFn: async () => {
      if (Object.values(courses).flat().length == 0) return [];
      const res = await client.course.$get({
        query: {
          courses: Object.values(courses)
            .flat()
            .sort((left, right) => left.localeCompare(right)),
        },
      });

      const data = await res.json();
      if (!data) throw new Error("No data");
      return data as CourseDefinition[];
    },
    placeholderData: (prev) =>
      (prev ?? []).filter((c: CourseDefinition) =>
        Object.values(courses).flat().includes(c.raw_id),
      ),
  });

  useEffect(() => {
    if (
      isFetching ||
      !user_courses_data.length ||
      !Object.keys(preferences.taSlots).length
    )
      return;
    const prune = (prefs: TimetableDisplayPreferences) =>
      normalizeTaSlots(prefs.taSlots, prefs.taCourses, user_courses_data);
    if (!valuesEqual(prune(preferences), preferences.taSlots))
      setPreferences((prev) => ({ ...prev, taSlots: prune(prev) }));
  }, [isFetching, user_courses_data, preferences, setPreferences]);

  const getSemesterCourses = useCallback(
    (semester: keyof CourseLocalStorage | undefined) => {
      if (!semester) return [];
      if (!courses[semester]) return [];
      const semesterFilteredCourses: CourseDefinition[] =
        user_courses_data.filter((course) =>
          courses[semester].includes(course.raw_id),
        );
      //sort according to the order in courses[semester]
      const sortedCourses = courses[semester]
        .map(
          (courseID) =>
            semesterFilteredCourses.find((c) => c.raw_id == courseID)!,
        )
        .filter(Boolean);
      return sortedCourses;
    },
    [courses, user_courses_data],
  );

  const getSemesterUnresolvedCourseIds = useCallback(
    (semesterId: keyof CourseLocalStorage | undefined) => {
      if (!semesterId) return [];
      return getUnresolvedCourseIds(
        courses[semesterId] ?? [],
        getSemesterCourses(semesterId),
      );
    },
    [courses, getSemesterCourses],
  );

  //handlers for courses
  const addCourse = (courseID: string | string[]) => {
    const courseIDs = Array.isArray(courseID) ? courseID : [courseID];
    setCourses((courses) => {
      //get first 5 characters of courseID
      let oldCourses = { ...courses };
      courseIDs.forEach((courseID) => {
        const semester = getSemesterFromID(courseID);
        if (!semester) throw new Error("Invalid courseID");
        const oldSemesterCourses = oldCourses[semester] ?? [];

        //check if courseID already exists
        if (oldSemesterCourses.includes(courseID)) return;

        setColorMap((colorMap) => {
          return {
            ...colorMap,
            [courseID]:
              currentColors[oldSemesterCourses.length % currentColors.length],
          };
        });
        oldCourses = {
          ...oldCourses,
          [semester]: [...oldSemesterCourses, courseID],
        };
        trackEvent("timetable_course_change", {
          action: "add",
          course_id: courseID,
          semester,
          course_count: oldSemesterCourses.length + 1,
        });
      });
      return oldCourses;
    });
  };

  // One-time import of the pre-2023 "semester_1121" list. The old key is left
  // in place and a marker records that it was imported, so nothing is lost if
  // a write fails. (This used to delete the semester it had just imported.)
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (window.localStorage.getItem(LEGACY_SEMESTER_MIGRATED_KEY)) return;
      const migrated = migrateLegacySemesterCourses(
        window.localStorage.getItem("semester_1121"),
      );
      if (!migrated) return;
      addCourse(Object.values(migrated).flat());
      window.localStorage.setItem(LEGACY_SEMESTER_MIGRATED_KEY, "1");
    } catch {
      // Storage unavailable: leave the legacy list for a later visit.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deleteCourse = (courseID: string | string[]) => {
    const courseIDs = Array.isArray(courseID) ? courseID : [courseID];
    setCourses((courses) => {
      //get first 5 characters of courseID
      let oldCourses = { ...courses };
      courseIDs.forEach((courseID) => {
        const semester = getSemesterFromID(courseID);
        if (!semester) throw new Error("Invalid courseID");
        const oldSemesterCourses = oldCourses[semester] ?? [];

        //check if courseID already exists
        if (!oldSemesterCourses.includes(courseID)) return;

        //remove color from colorMap
        setColorMap((colorMap) => {
          const newColorMap = { ...colorMap };
          delete newColorMap[courseID];
          return newColorMap;
        });

        oldCourses = {
          ...oldCourses,
          [semester]: oldSemesterCourses.filter((c) => c != courseID),
        };
        trackEvent("timetable_course_change", {
          action: "remove",
          course_id: courseID,
          semester,
          course_count: Math.max(0, oldSemesterCourses.length - 1),
        });
      });

      return oldCourses;
    });
  };

  const setColor = (courseID: string, color: string) => {
    setColorMap((colorMap) => {
      const newColorMap = {
        ...colorMap,
        [courseID]: color,
      };
      return newColorMap;
    });
  };

  const isCourseSelected = useCallback(
    (courseID: string) => {
      const semester = getSemesterFromID(courseID);
      if (!semester) throw new Error("Invalid courseID");
      const oldSemesterCourses = courses[semester] ?? [];

      //check if courseID already exists
      return oldSemesterCourses.includes(courseID);
    },
    [courses],
  );

  const semesterCourses = courses[semester] ?? [];
  const semesterCustomItems = Array.isArray(customItems[semester])
    ? customItems[semester]
    : [];

  useEffect(() => {
    setAnalyticsUserProperties({
      timetable_courses_bucket: bucketCount(semesterCourses.length),
    });
  }, [semesterCourses.length]);

  const getSemesterCustomItems = useCallback(
    (semesterId: string | undefined) =>
      semesterId && Array.isArray(customItems[semesterId])
        ? customItems[semesterId]
        : [],
    [customItems],
  );

  const addCustomItem = useCallback(
    (item: CustomTimetableItem, targetSemester = semester) => {
      setCustomItems((items) => ({
        ...items,
        [targetSemester]: [
          ...(Array.isArray(items[targetSemester])
            ? items[targetSemester]
            : []),
          item,
        ],
      }));
      trackEvent("timetable_custom_item", {
        action: "add",
        semester: targetSemester,
      });
    },
    [semester, setCustomItems],
  );

  const updateCustomItem = useCallback(
    (item: CustomTimetableItem) => {
      setCustomItems((items) => ({
        ...items,
        [semester]: (Array.isArray(items[semester]) ? items[semester] : []).map(
          (current) => (current.id === item.id ? item : current),
        ),
      }));
      trackEvent("timetable_custom_item", {
        action: "update",
        semester,
      });
    },
    [semester, setCustomItems],
  );

  const deleteCustomItem = useCallback(
    (itemId: string) => {
      setCustomItems((items) => ({
        ...items,
        [semester]: (Array.isArray(items[semester])
          ? items[semester]
          : []
        ).filter((item) => item.id !== itemId),
      }));
      trackEvent("timetable_custom_item", {
        action: "delete",
        semester,
      });
    },
    [semester, setCustomItems],
  );

  const setCustomItemColor = useCallback(
    (itemId: string, color: string) => {
      setCustomItems((items) => ({
        ...items,
        [semester]: (Array.isArray(items[semester]) ? items[semester] : []).map(
          (item) => (item.id === itemId ? { ...item, color } : item),
        ),
      }));
    },
    [semester, setCustomItems],
  );

  const clearCourses = () => {
    setCourses({});
  };

  const currentColors = useMemo(() => {
    //merge default colors with user defined colors
    const colors = { ...timetableColors, ...userDefinedColors };
    //check if timetableTheme exists in colors
    if (!Object.keys(colors).includes(timetableTheme)) {
      return colors[Object.keys(colors)[0]];
    }
    return colors[timetableTheme];
  }, [timetableTheme, userDefinedColors]);

  const restoreCourses = useCallback(
    (nextCourses: CourseLocalStorage) => {
      setCourses(nextCourses);
      setColorMap((existingColors) => {
        const nextColors = { ...existingColors };
        let changed = false;

        Object.values(nextCourses).forEach((semesterCourses) => {
          semesterCourses.forEach((courseID, index) => {
            if (
              nextColors[courseID] !== undefined ||
              currentColors.length === 0
            ) {
              return;
            }
            nextColors[courseID] = currentColors[index % currentColors.length];
            changed = true;
          });
        });

        return changed ? nextColors : existingColors;
      });
    },
    [currentColors, setColorMap, setCourses],
  );

  const isCoursesEmpty = useMemo(() => {
    return Object.keys(courses).length == 0;
  }, [courses]);

  return {
    getSemesterCourses,
    getSemesterUnresolvedCourseIds,
    timetableDataReady: coursesSyncReady && colorMapSyncReady,
    // True while the last read of the account's course list failed, i.e. the
    // local list may be missing courses that exist remotely.
    timetableSyncError: Boolean(coursesSyncError),
    timetableSyncStatus: coursesSyncStatus,
    colorMap,
    semester,
    timetableTheme,
    currentColors,
    userDefinedColors,
    setSemester,
    semesterCourses,
    setCourses,
    restoreCourses,
    setColorMap,
    addCourse,
    deleteCourse,
    clearCourses,
    isCourseSelected,
    setTimetableTheme,
    setUserDefinedColors,
    setColor,
    isLoading,
    isFetchingCourses: isFetching,
    isCoursesEmpty,
    error,
    courses,
    customItems,
    semesterCustomItems,
    getSemesterCustomItems,
    setCustomItems,
    customItemsDataReady,
    hoverCourse,
    setHoverCourse,
    preferences,
    setPreferences,
    addCustomItem,
    updateCustomItem,
    deleteCustomItem,
    setCustomItemColor,
    favourites,
    setFavourites,
  };
};

const useUserTimetable = () => useContext(userTimetableContext);

const ReminderPrompt = lazy(
  () => import("@/components/Timetable/ReminderPrompt"),
);

export const UserTimetableProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const timetable = useUserTimetableProvider();
  const [pending, setPending] = useState(false);
  const close = useCallback(() => setPending(false), []);
  // Only public additions should prompt. Legacy migration uses the internal method.
  const addCourse = (ids: string | string[]) => {
    const added = [...new Set(typeof ids === "string" ? [ids] : ids)].filter(
      (id) => !timetable.isCourseSelected(id),
    );
    timetable.addCourse(ids);
    if (
      added.length &&
      checkPrompt(added.length, detectPushSupport().supported)
    )
      setPending(true);
  };
  const value = { ...timetable, addCourse };
  return (
    <userTimetableContext.Provider value={value}>
      {children}
      {pending && (
        <Suspense fallback={null}>
          <ReminderPrompt close={close} />
        </Suspense>
      )}
    </userTimetableContext.Provider>
  );
};

export default useUserTimetable;
