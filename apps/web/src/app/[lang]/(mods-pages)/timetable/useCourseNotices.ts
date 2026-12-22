import { useMemo } from "react";
import { useLocalStorage } from "usehooks-ts";
import { useQuery } from "@tanstack/react-query";
import client from "@/config/api";
import type { CourseDefinition } from "@/config/supabase";
import { parseCourseChanges } from "../courses/[courseId]/courseChanges";
import {
  getCourseChangesForNotice,
  selectUrgentCourseChanges,
} from "./changeNotice";

const SEEN_STORAGE_KEY = "course_change_notice_seen";
const MAX_SEEN_IDS = 500;

function deserializeSeenIds(stored: string): number[] {
  try {
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (id): id is number => typeof id === "number" && Number.isFinite(id),
      )
      .slice(-MAX_SEEN_IDS);
  } catch {
    return [];
  }
}
export function useCourseNotices(
  courses: readonly CourseDefinition[],
  semester: string | undefined,
) {
  const [ids, setIds] = useLocalStorage<number[]>(SEEN_STORAGE_KEY, [], {
    deserializer: deserializeSeenIds,
  });
  const seenIds = useMemo(() => new Set(ids), [ids]);
  const courseIds = useMemo(
    () =>
      [...new Set(courses.map((course) => course.raw_id))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [courses],
  );
  const {
    data: changes,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["course-change-notice", semester, courseIds],
    queryFn: async () => {
      const response = await client.course.changes["for-courses"].$get({
        query: { courses: courseIds, days: "14" },
      });
      if (!response.ok) throw new Error("Failed to load timetable changes");
      return parseCourseChanges(await response.json());
    },
    enabled: Boolean(semester) && courseIds.length > 0,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const coursesById = useMemo(
    () => new Map(courses.map((course) => [course.raw_id, course])),
    [courses],
  );
  const notices = useMemo(
    () =>
      selectUrgentCourseChanges(
        getCourseChangesForNotice(changes, isLoading, error),
        seenIds,
      ).filter((notice) => coursesById.has(notice.raw_id)),
    [changes, coursesById, error, isLoading, seenIds],
  );

  const markAllSeen = () => {
    const next = new Set(seenIds);
    for (const notice of notices)
      for (const change of notice.changes) next.add(change.id);
    setIds([...next].slice(-MAX_SEEN_IDS));
  };
  return { notices, coursesById, markAllSeen, isLoading, error };
}
