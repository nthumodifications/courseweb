import { useEffect, useState, useSyncExternalStore } from "react";
import {
  getDefaultSemester,
  getSemesterRevision,
  semesterInfo,
  subscribeSemesters,
} from "@courseweb/shared";

export const useSemesterRevision = () =>
  useSyncExternalStore(
    subscribeSemesters,
    getSemesterRevision,
    getSemesterRevision,
  );

export const useSemesters = () => {
  useSemesterRevision();
  return semesterInfo;
};

/** Re-render when hydrated dates or the local calendar day changes. */
export const useDefaultSemesterId = () => {
  useSemesterRevision();
  const [dayVersion, setDayVersion] = useState(0);
  useEffect(() => {
    const now = new Date();
    const nextDay = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      100,
    );
    const timer = window.setTimeout(() => {
      setDayVersion((version) => version + 1);
    }, nextDay.getTime() - now.getTime());
    return () => window.clearTimeout(timer);
  }, [dayVersion]);

  return getDefaultSemester().id;
};

/**
 * The newest semester whose courses are published. From publication until the
 * current semester ends this is the next one, which is what people are
 * choosing courses for.
 */
export const useLatestCourseSemesterId = () => {
  const defaultSemester = useDefaultSemesterId();
  return semesterInfo.reduce(
    (latest, semester) =>
      semester.hasCourses && semester.id > latest ? semester.id : latest,
    defaultSemester,
  );
};
