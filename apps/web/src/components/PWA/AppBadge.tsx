import { useEffect } from "react";
import { useLocalStorage } from "usehooks-ts";
import { isStandalone } from "@/lib/push/push";
import { useDefaultSemesterId, useSemesters } from "@/hooks/useSemesters";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { fromTaipeiCalendarDate, startOfTaipeiDay } from "@/helpers/dates";
import { remainingClasses } from "@/helpers/appBadge";
import { useCourseNotices } from "@/app/[lang]/(mods-pages)/timetable/useCourseNotices";
import type { MinimalCourse } from "@/types/courses";

export const badgeAvailable = () =>
  isStandalone() &&
  typeof navigator.setAppBadge === "function" &&
  typeof navigator.clearAppBadge === "function";
export const useBadgeMode = () =>
  useLocalStorage<"classes" | "changes" | "off">("app-badge", "classes");

function displayBadge(count: number) {
  void (count ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(
    () => {},
  );
}

function ClassBadge() {
  const semesters = useSemesters();
  const { getSemesterCourses, getSemesterCustomItems, preferences } =
    useUserTimetable();
  useEffect(() => {
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const now = new Date();
      const day = startOfTaipeiDay(now);
      const active = semesters.filter(
        (s) =>
          fromTaipeiCalendarDate(s.begins) <= day &&
          day <= fromTaipeiCalendarDate(s.ends),
      );
      const { count, next } = remainingClasses(
        now,
        active.flatMap((s) => getSemesterCourses(s.id)) as MinimalCourse[],
        active.flatMap((s) => getSemesterCustomItems(s.id)),
        preferences,
      );
      displayBadge(count);
      timer = window.setTimeout(update, Math.max(1, next - Date.now()));
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [semesters, getSemesterCourses, getSemesterCustomItems, preferences]);
  return null;
}

function ChangeBadge() {
  const semester = useDefaultSemesterId();
  const { getSemesterCourses } = useUserTimetable();
  const { notices, isLoading, error } = useCourseNotices(
    getSemesterCourses(semester),
    semester,
  );
  useEffect(() => {
    const update = () => {
      if (!isLoading && !error) displayBadge(notices.length);
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [isLoading, error, notices.length]);
  return null;
}

function InstalledBadge() {
  const [mode] = useBadgeMode();
  useEffect(() => {
    if (mode === "off") displayBadge(0);
    // The push worker cannot read localStorage. Only installed windows write this flag.
    if ("caches" in window)
      void caches
        .open("app-badge")
        .then(async (cache) => {
          const key = "/course-changes-enabled";
          if (mode === "changes") await cache.put(key, new Response("1"));
          else await cache.delete(key);
        })
        .catch(() => {});
  }, [mode]);
  if (mode === "classes") return <ClassBadge />;
  return mode === "changes" ? <ChangeBadge /> : null;
}
export function AppBadge() {
  return badgeAvailable() ? <InstalledBadge /> : null;
}
