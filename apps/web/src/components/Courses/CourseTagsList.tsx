import { cn } from "@courseweb/ui";
import { CourseDefinition } from "@/config/supabase";
import useDictionary from "@/dictionaries/useDictionary";
import { getGECType } from "@/helpers/courses";
import {
  DetailedHTMLProps,
  FC,
  HTMLAttributes,
  PropsWithChildren,
} from "react";
import { useLocalizedZhData } from "@/hooks/useLocalizedZh";
import { decodeCourseText } from "@/lib/course-text";
import {
  isChineseCourseLanguage,
  isEnglishCourseLanguage,
} from "@/lib/course-language";

export const hasKnownCourseCapacity = (capacity: number | null | undefined) =>
  capacity != null;
export { isChineseCourseLanguage, isEnglishCourseLanguage };

const HighlightItem: FC<
  PropsWithChildren<
    DetailedHTMLProps<HTMLAttributes<HTMLDivElement>, HTMLDivElement>
  >
> = ({ children, className, ...props }) => {
  return (
    <div
      className={cn(
        `flex min-w-[52px] flex-row items-center justify-center space-x-2 rounded-md bg-muted px-1 py-1 text-xs text-foreground select-none`,
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
};
const CourseTagList = ({
  course,
  isTa = false,
  showCredits = true,
  showEnrollment = true,
  showAdditionalTags = true,
  priority,
}: {
  course: CourseDefinition;
  isTa?: boolean;
  showCredits?: boolean;
  showEnrollment?: boolean;
  showAdditionalTags?: boolean;
  priority?: number;
}) => {
  const dict = useDictionary();
  const localizeData = useLocalizedZhData();
  return (
    <div className="flex flex-row flex-wrap gap-1 text-sm">
      {isTa && (
        <HighlightItem className="bg-primary/10 text-primary font-medium">
          {dict.timetable.course_actions.ta_short}
        </HighlightItem>
      )}
      {showAdditionalTags && course.closed_mark && (
        <HighlightItem className="bg-destructive text-destructive-foreground">
          {localizeData(decodeCourseText(course.closed_mark))}
        </HighlightItem>
      )}
      {showEnrollment && (
        <>
          {hasKnownCourseCapacity(course.capacity) && (
            <HighlightItem>
              <span className="">
                {course.capacity}
                {(course.reserve ?? 0) > 0 && (
                  <>{` ${dict.course.tags.reserve_prefix} ${course.reserve}`}</>
                )}{" "}
                {dict.course.tags.people}
              </span>
            </HighlightItem>
          )}
          {course.enrolled != undefined && (
            <HighlightItem>
              <span className="">
                {course.enrolled} {dict.course.tags.enrolled_suffix}{" "}
              </span>
            </HighlightItem>
          )}
        </>
      )}
      {showCredits && (
        <HighlightItem>
          <span className={isTa ? "text-muted-foreground" : undefined}>
            {course.credits} {dict.course.credits}
          </span>
        </HighlightItem>
      )}
      {showAdditionalTags && course.tags.includes("16周") && (
        <HighlightItem>
          <span className="">{dict.course.tags.sixteen_weeks}</span>
        </HighlightItem>
      )}
      {showAdditionalTags && course.tags.includes("18周") && (
        <HighlightItem>
          <span className="">{dict.course.tags.eighteen_weeks}</span>
        </HighlightItem>
      )}
      {isEnglishCourseLanguage(course.language) ? (
        <HighlightItem className="bg-primary/10 text-primary">
          {dict.course.tags.english}
        </HighlightItem>
      ) : (
        // Chinese is the default, so compact lists (timetable, favourites)
        // only call out English-taught courses.
        showAdditionalTags && (
          <HighlightItem>{dict.course.tags.chinese}</HighlightItem>
        )
      )}
      {showAdditionalTags && course.tags.includes("X-Class") && (
        <HighlightItem className="bg-destructive text-destructive-foreground">
          {dict.course.tags.x_class}
        </HighlightItem>
      )}
      {showAdditionalTags && (course.ge_target?.trim() || "").length > 0 && (
        <HighlightItem>
          {course.ge_target
            ? localizeData(decodeCourseText(course.ge_target))
            : null}{" "}
          {dict.course.tags.general_education}
        </HighlightItem>
      )}
      {showAdditionalTags && getGECType(course.ge_type || "") && (
        <HighlightItem>
          {dict.course.tags.general_education_core}{" "}
          {getGECType(course.ge_type!)}
        </HighlightItem>
      )}
      {showAdditionalTags && priority != null && priority !== 0 && (
        <HighlightItem className="bg-foreground text-muted">
          {priority} {dict.timetable.priority}
        </HighlightItem>
      )}
    </div>
  );
};

export default CourseTagList;
