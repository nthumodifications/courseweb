import { useCallback, useEffect, useRef } from "react";
import type { CourseDefinition } from "@/config/supabase";

/** Own a course preview until the pointer leaves, add is clicked, or the row unmounts. */
export const useCourseHoverPreview = (
  course: CourseDefinition | null | undefined,
  setHoverCourse: (course: CourseDefinition | null) => void,
) => {
  const isHoveringRef = useRef(false);

  useEffect(() => {
    return () => {
      if (isHoveringRef.current) {
        isHoveringRef.current = false;
        setHoverCourse(null);
      }
    };
  }, [setHoverCourse]);

  return useCallback(
    (hovering: boolean) => {
      if (hovering && course) {
        isHoveringRef.current = true;
        setHoverCourse(course);
      } else if (isHoveringRef.current) {
        isHoveringRef.current = false;
        setHoverCourse(null);
      }
    },
    [course, setHoverCourse],
  );
};
