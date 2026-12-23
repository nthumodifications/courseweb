import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import client from "@/config/api";
import { getTaipeiDateKey } from "@/helpers/dates";

export type CourseDate = {
  raw_id: string;
  id: number;
  type: string;
  title: string;
  date: string;
};

const empty: CourseDate[] = [];
const useCourseDates = (courseIds: string[]) => {
  const sortedIds = useMemo(
    () => [...courseIds].sort((left, right) => left.localeCompare(right)),
    [courseIds],
  );

  const {
    data = empty,
    isLoading,
    error,
  } = useQuery<CourseDate[]>({
    queryKey: ["course-dates", ...sortedIds],
    queryFn: async () => {
      const res = await client.course.dates.$get({
        query: { courses: sortedIds },
      });
      if (!res.ok) throw Error(res.statusText);
      return res.json();
    },
    enabled: sortedIds.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const dateMap = useMemo(() => {
    const map = new Map<string, CourseDate[]>();
    for (const d of data) {
      if (!map.has(d.raw_id)) map.set(d.raw_id, []);
      map.get(d.raw_id)!.push(d);
    }
    return map;
  }, [data]);

  const getCourseDateForDay = useCallback(
    (rawId: string, day: Date): CourseDate | null => {
      const dates = dateMap.get(rawId) ?? [];
      const dayKey = getTaipeiDateKey(day);
      return dates.find((d) => d.date === dayKey) ?? null;
    },
    [dateMap],
  );

  return { data, isLoading, error, getCourseDateForDay };
};

export default useCourseDates;
