import { Fragment } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { toPrettySemester } from "@/helpers/semester";
import type { ModuleOffering } from "@/lib/modules";
import type { ModuleScore } from "@/lib/module-insights";
import { CourseDialogLink } from "@/components/Courses/CourseDialog";
import { InstructorLink } from "@/components/Courses/InstructorLink";
import { contentLanguage } from "@/helpers/contentLanguage";
import { useLocalizedZhData } from "@/hooks/useLocalizedZh";
import { decodeCourseText } from "@/lib/course-text";
import { normaliseInstructorName } from "@/lib/instructors";

type Dictionary = ReturnType<typeof useDictionary>;

const sectionLabel = (dict: Dictionary, classCode: string) =>
  classCode === "0" ? dict.course.module.default_section : `#${classCode}`;

const offeringLink = (lang: string, rawId: string) =>
  `/${lang}/courses/${encodeURIComponent(rawId)}`;

const getTimeVenuePairs = (
  offering: Pick<ModuleOffering, "times" | "venues">,
) =>
  Array.from(
    {
      length: Math.max(
        1,
        offering.times?.length ?? 0,
        offering.venues?.length ?? 0,
      ),
    },
    (_, index) => ({
      time: offering.times?.[index]?.trim() ?? "",
      venue: offering.venues?.[index]?.trim() ?? "",
    }),
  );

const formatScoreValue = (value: number, type: string) =>
  value.toFixed(type === "gpa" ? 2 : 1);

export const CourseOfferingRow = ({
  offering,
  lang,
  dict,
  showSemester,
  score,
  clash = false,
  omitInstructor,
}: {
  offering: ModuleOffering;
  lang: string;
  dict: Dictionary;
  showSemester: boolean;
  score?: ModuleScore;
  clash?: boolean;
  omitInstructor?: string;
}) => {
  const localizeData = useLocalizedZhData();
  const contentLang = contentLanguage(lang);
  const { details, tags, module: moduleCopy } = dict.course;
  const omittedKey = omitInstructor
    ? normaliseInstructorName(omitInstructor)
    : null;

  const teacherZh = offering.teacher_zh ?? [];
  const teacherEn = offering.teacher_en ?? [];
  const bilingualAligned = teacherZh.length === teacherEn.length;
  const instructors = teacherZh
    .map((zhName, index) => ({
      zhName,
      displayName:
        contentLang === "en" && bilingualAligned && teacherEn[index]?.trim()
          ? decodeCourseText(teacherEn[index])
          : localizeData(decodeCourseText(zhName)),
    }))
    .filter(
      (entry) =>
        entry.zhName.trim().length > 0 &&
        (!omittedKey || normaliseInstructorName(entry.zhName) !== omittedKey),
    );

  const pairs = getTimeVenuePairs(offering);
  const hasSchedule = pairs.some((pair) => pair.time || pair.venue);
  const hasCapacity = offering.capacity != null && offering.capacity > 0;
  const hasEnrolled = offering.enrolled != null && offering.enrolled > 0;
  const full =
    hasCapacity &&
    offering.enrolled != null &&
    offering.enrolled >= offering.capacity!;

  const seatText =
    hasCapacity && hasEnrolled
      ? `${offering.enrolled}/${offering.capacity}`
      : hasCapacity
        ? `${moduleCopy.capacity} ${offering.capacity}`
        : hasEnrolled
          ? `${offering.enrolled} ${tags.enrolled_suffix}`
          : moduleCopy.not_available;

  const showSection =
    Boolean(omittedKey) || offering.class !== "0" || instructors.length === 0;

  return (
    <div className="relative grid grid-cols-[3.75rem_minmax(0,1fr)_auto_auto] items-start py-2 text-sm hover:bg-muted @4xl:grid-cols-[3.75rem_7rem_minmax(0,1fr)_12rem_5rem_1.5rem]">
      <div className="col-start-1 row-start-1 whitespace-nowrap pr-2 font-medium tabular-nums">
        {showSemester && toPrettySemester(offering.semester)}
      </div>

      <div className="col-start-2 row-start-1 pr-2">
        {instructors.length > 0 && (
          <span>
            {instructors.map((instructor, index) => (
              <Fragment key={`${instructor.zhName}-${index}`}>
                {index > 0 ? (contentLang === "en" ? ", " : "、") : ""}
                <span className="pointer-events-none relative z-10 [&_a]:pointer-events-auto">
                  <InstructorLink lang={contentLang} name={instructor.zhName}>
                    {instructor.displayName}
                  </InstructorLink>
                </span>
              </Fragment>
            ))}
          </span>
        )}
        {showSection && (
          <span
            className={cn(
              instructors.length > 0 && "ml-1.5",
              "text-muted-foreground",
            )}
          >
            {sectionLabel(dict, offering.class)}
          </span>
        )}
      </div>

      <div
        className={cn(
          "col-span-3 col-start-2 row-start-2 pr-2 @4xl:col-span-1 @4xl:col-start-3 @4xl:row-start-1",
          clash ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {hasSchedule
          ? pairs.map(({ time, venue }, pairIndex) => (
              <div key={pairIndex}>
                {[venue && localizeData(decodeCourseText(venue)), time]
                  .filter(Boolean)
                  .join(" ")}
              </div>
            ))
          : moduleCopy.not_available}
      </div>

      <div className="col-span-3 col-start-2 row-start-3 flex flex-wrap gap-1 pr-2 @4xl:col-span-1 @4xl:col-start-4 @4xl:row-start-1">
        {score && (
          <>
            <span>
              {score.type === "percent" ? details.percent_score : "GPA"}{" "}
              <b className="tabular-nums">
                {formatScoreValue(score.average, score.type)}
              </b>
            </span>
            <span className="text-muted-foreground tabular-nums">
              {details.standard_deviation}{" "}
              {formatScoreValue(score.std_dev, score.type)}
            </span>
          </>
        )}
      </div>

      <div
        className={cn(
          "col-start-3 row-start-1 pr-2 text-right tabular-nums @4xl:col-start-5",
          full
            ? "text-destructive"
            : !hasEnrolled
              ? "text-muted-foreground"
              : undefined,
        )}
      >
        {seatText}
      </div>

      <CourseDialogLink
        to={offeringLink(lang, offering.raw_id)}
        aria-label={`${moduleCopy.view_offering} ${toPrettySemester(offering.semester)} ${sectionLabel(dict, offering.class)}`}
        className="col-start-4 row-start-1 flex justify-end pt-0.5 text-muted-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary @4xl:col-start-6"
      >
        <ChevronRight aria-hidden="true" className="size-4" />
      </CourseDialogLink>
    </div>
  );
};
