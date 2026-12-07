import { useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ExternalLink, Info } from "lucide-react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, AlertDescription, Button, cn } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { CourseOfferingRow } from "@/components/Courses/CourseOfferingRow";
import { CourseDialogLink } from "@/components/Courses/CourseDialog";
import { ModuleLoading } from "@/components/Courses/ModuleLoading";
import {
  clusterEnglishNames,
  decodeInstructorRouteParam,
  getInstructorEnglishNames,
  getInstructorGradeHistory,
  getInstructorModuleTitle,
  groupInstructorOfferings,
  formatInstructorEnglishNames,
  isInstructorPageName,
  normaliseInstructorName,
} from "@/lib/instructors";
import { getInstructorOfferings, getModuleScores } from "@/lib/modules";
import {
  getLanguages,
  summariseScores,
  type ModuleScore,
} from "@/lib/module-insights";
import {
  COURSE_PAGE_SECTION_CLASS,
  CourseDetailRow,
  CoursePageErrorPage,
  CoursePageContent,
  CoursePageState,
  CourseTocItem,
} from "@/components/Courses/CoursePageFrame";
import { contentLanguage } from "@/helpers/contentLanguage";
import { useLocalizedZhData } from "@/hooks/useLocalizedZh";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { getFavouriteCourseConflicts } from "@/app/[lang]/(mods-pages)/courses/favouriteCourseConflicts";
import { decodeCourseText } from "@/lib/course-text";
import type { Semester } from "@/types/courses";
import type { Language } from "@/types/settings";
import ReviewsSection from "@/components/Reviews/ReviewsSection";

const STALE_TIME = 24 * 60 * 60 * 1000;

type Dictionary = ReturnType<typeof useDictionary>;

const scoreLabel = (
  score: { average: number; type: string },
  dict: Dictionary,
) =>
  `${score.average.toFixed(score.type === "gpa" ? 2 : 1)} ${
    score.type === "gpa"
      ? dict.course.module.stats.gpa_scale
      : dict.course.module.stats.percent_scale
  }`;

const academicYearRange = (semesters: readonly string[]) => {
  const years = semesters.map((semester) => Number(semester.slice(0, 3)));
  const min = Math.min(...years);
  const max = Math.max(...years);
  return min === max ? `${min}` : `${min}–${max}`;
};

const moduleAnchorId = (key: string) =>
  `instructor-module-${key.replace(/[^A-Za-z0-9_-]/g, "-")}`;

const InstructorModule = ({
  group,
  lang,
  name,
  scores,
  scoresByRawId,
  hasClash,
  dict,
}: {
  group: ReturnType<typeof groupInstructorOfferings>[number];
  lang: string;
  name: string;
  scores: ModuleScore[];
  scoresByRawId: Map<string, ModuleScore>;
  hasClash: (
    offering: ReturnType<
      typeof groupInstructorOfferings
    >[number]["offerings"][number],
  ) => boolean;
  dict: Dictionary;
}) => {
  const localizeData = useLocalizedZhData();
  const [showAll, setShowAll] = useState(false);
  const gradeHistory = getInstructorGradeHistory(group.offerings, scores, name);
  const rawTitle = getInstructorModuleTitle(group, lang);
  const moduleTitle =
    contentLanguage(lang) === "en"
      ? decodeCourseText(rawTitle)
      : localizeData(decodeCourseText(rawTitle));

  const offeringsBySemester = useMemo(() => {
    const grouped: {
      semester: string;
      offerings: typeof group.offerings;
    }[] = [];
    for (const offering of group.offerings) {
      const last = grouped.at(-1);
      if (last && last.semester === offering.semester) {
        last.offerings.push(offering);
      } else {
        grouped.push({ semester: offering.semester, offerings: [offering] });
      }
    }
    return grouped;
  }, [group.offerings]);

  const latestGroups = offeringsBySemester.slice(0, 4);
  const olderGroups = offeringsBySemester.slice(4);

  const renderSemesterGroup = (entry: (typeof offeringsBySemester)[number]) =>
    entry.offerings.map((offering, index) => (
      <CourseOfferingRow
        key={offering.raw_id}
        offering={offering}
        lang={lang}
        dict={dict}
        showSemester={index === 0}
        score={scoresByRawId.get(offering.raw_id)}
        clash={hasClash(offering)}
        omitInstructor={name}
      />
    ));

  return (
    <section
      id={moduleAnchorId(group.key)}
      className="flex min-w-0 flex-col gap-2 py-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <CourseDialogLink
          to={`/${lang}/courses/module/${encodeURIComponent(group.key)}`}
          className="group inline-flex min-w-0 flex-wrap items-baseline gap-2 underline-offset-4 hover:underline"
        >
          <span className="font-bold text-base">{moduleTitle}</span>
          <span className="text-sm font-medium text-muted-foreground">
            {group.department} {group.course}
          </span>
          <ChevronRight
            className="size-4 shrink-0 self-center text-muted-foreground"
            aria-hidden="true"
          />
        </CourseDialogLink>
        {gradeHistory.mode === "average" && gradeHistory.average && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {dict.course.instructor.average_grade}{" "}
            <span className="font-medium text-foreground">
              {scoreLabel(gradeHistory.average, dict)}
            </span>
            ・{gradeHistory.average.count} {dict.course.module.stats.classes}
          </span>
        )}
      </div>

      <div className="divide-y divide-border">
        {latestGroups.map(renderSemesterGroup)}
        {showAll && olderGroups.map(renderSemesterGroup)}
      </div>

      {olderGroups.length > 0 && (
        <button
          type="button"
          className="inline-flex min-h-10 w-fit items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground hover:underline"
          aria-expanded={showAll}
          onClick={() => setShowAll((value) => !value)}
        >
          <span>
            {showAll
              ? dict.course.module.show_fewer
              : `${dict.course.module.show_all} ${offeringsBySemester.length} ${dict.course.module.semesters_count}`}
          </span>
          <ChevronDown
            className={cn("size-4", showAll && "rotate-180")}
            aria-hidden="true"
          />
        </button>
      )}
    </section>
  );
};

export const InstructorPageContent = ({
  lang,
  name,
  inDialog = false,
}: {
  lang: Language;
  name: string;
  inDialog?: boolean;
}) => {
  const displayName = normaliseInstructorName(name);
  const showInstructorActions = isInstructorPageName(name);
  const dict = useDictionary();
  const localizeData = useLocalizedZhData();
  const { getSemesterCourses } = useUserTimetable();
  const rootRef = useRef<HTMLDivElement>(null);
  const {
    data: offerings,
    error,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ["instructor", name],
    queryFn: () => getInstructorOfferings(name),
    enabled: Boolean(name),
    staleTime: STALE_TIME,
    gcTime: STALE_TIME * 7,
  });
  const rawIds = useMemo(
    () => offerings?.map((offering) => offering.raw_id) ?? [],
    [offerings],
  );
  const { data: scores = [] } = useQuery({
    queryKey: ["instructor-scores", rawIds],
    queryFn: () => getModuleScores(rawIds),
    enabled: rawIds.length > 0,
    staleTime: STALE_TIME,
    retry: false,
  });
  const scoresByRawId = useMemo(() => {
    const map = new Map<string, ModuleScore>();
    for (const score of scores) {
      if (!map.has(score.raw_id)) map.set(score.raw_id, score);
    }
    return map;
  }, [scores]);

  const instructorOfferings = offerings ?? [];
  const groups = groupInstructorOfferings(instructorOfferings);
  const reviewCourseLabels = useMemo(
    () =>
      Object.fromEntries(
        groups.map((group) => [
          group.key,
          [
            `${group.department} ${group.course}`,
            getInstructorModuleTitle(group, lang),
          ]
            .filter(Boolean)
            .join("・"),
        ]),
      ),
    [groups, lang],
  );
  const englishNames = getInstructorEnglishNames(instructorOfferings, name);
  const namesakeClusters = clusterEnglishNames(englishNames);
  const departments = [...new Set(groups.map((group) => group.department))];
  const allSemesters = [
    ...new Set(instructorOfferings.map((offering) => offering.semester)),
  ].sort((left, right) => left.localeCompare(right));
  const languages = getLanguages(instructorOfferings)
    .slice(0, 2)
    .map((entry) => entry.value)
    .join(" / ");
  // Only show an instructor-level average when at least three offerings have published grades.
  const overallScore = useMemo(() => {
    const summary = summariseScores(scores)[0];
    return summary && summary.count >= 3 ? summary : null;
  }, [scores]);

  const title = displayName
    ? `${displayName} | NTHUMods`
    : `${dict.course.instructor.title} | NTHUMods`;
  const instructorErrorTitle = error
    ? dict.common.load_error
    : dict.course.module.no_offerings;
  const renderState = (children: ReactNode) => (
    <CoursePageState lang={lang} dict={dict} inDialog={inDialog} title={title}>
      {children}
    </CoursePageState>
  );

  if (isLoading) {
    return renderState(<ModuleLoading />);
  }

  if (error || instructorOfferings.length === 0) {
    return (
      <CoursePageErrorPage
        lang={lang}
        dict={dict}
        inDialog={inDialog}
        pageTitle={title}
        error={Boolean(error)}
        title={instructorErrorTitle}
        retryLabel={dict.common.try_again}
        onRetry={() => void refetch()}
      />
    );
  }

  const contentLang = contentLanguage(lang);
  const handleTocNavigate = inDialog
    ? (event: React.MouseEvent<HTMLAnchorElement>) => {
        const href = event.currentTarget.getAttribute("href");
        if (!href?.startsWith("#")) return;
        const target = rootRef.current?.querySelector(href);
        if (!target) return;
        event.preventDefault();
        target.scrollIntoView({ block: "start" });
      }
    : undefined;

  const hasClash = (offering: (typeof instructorOfferings)[number]) =>
    getFavouriteCourseConflicts(
      offering,
      getSemesterCourses(offering.semester as Semester),
    ).length > 0;

  return (
    <CoursePageState
      lang={lang}
      dict={dict}
      inDialog={inDialog}
      title={title}
      description={`${displayName} ${dict.course.instructor.description}`}
    >
      <CoursePageContent inDialog={inDialog}>
        <div ref={rootRef} className="@container min-w-0">
          <div className="grid min-w-0 pb-6 @4xl:grid-cols-[minmax(0,1fr)_340px] @4xl:grid-rows-[auto_1fr] @4xl:gap-x-10 @4xl:gap-y-3">
            <div className="contents @4xl:col-start-1 @4xl:row-span-2 @4xl:row-start-1 @4xl:flex @4xl:min-w-0 @4xl:flex-col">
              <header className="order-1 flex min-w-0 flex-col gap-1 pb-3 @4xl:order-none">
                <div className="text-sm font-medium text-muted-foreground">
                  {dict.course.instructor.title}
                  {departments.length > 0 && `・${departments.join(" / ")}`}
                </div>
                <h1 className="min-w-0 whitespace-normal font-bold text-xl">
                  {localizeData(displayName)}
                </h1>
                {englishNames.length > 0 && (
                  <p className="min-w-0 whitespace-normal text-sm text-muted-foreground">
                    {formatInstructorEnglishNames(englishNames)}
                  </p>
                )}
              </header>

              <div className="contents @4xl:block @4xl:divide-y @4xl:divide-border @4xl:border-t @4xl:border-border">
                {showInstructorActions && namesakeClusters.length > 1 && (
                  <div className={cn(COURSE_PAGE_SECTION_CLASS, "order-3")}>
                    <Alert>
                      <Info className="h-4 w-4" />
                      <AlertDescription>
                        {dict.course.instructor.namesake_notice}{" "}
                        <span className="font-medium">
                          {formatInstructorEnglishNames(englishNames)}
                        </span>
                      </AlertDescription>
                    </Alert>
                  </div>
                )}

                <section
                  id="instructor-offerings"
                  className={cn(
                    COURSE_PAGE_SECTION_CLASS,
                    "order-4 flex flex-col gap-2",
                  )}
                >
                  <h3 className="font-bold">
                    {dict.course.instructor.offerings}
                  </h3>
                  <div className="divide-y divide-border">
                    {groups.map((group) => (
                      <InstructorModule
                        key={group.key}
                        group={group}
                        lang={lang}
                        name={name}
                        scores={scores}
                        scoresByRawId={scoresByRawId}
                        hasClash={hasClash}
                        dict={dict}
                      />
                    ))}
                  </div>
                </section>

                <section
                  id="native-reviews"
                  className={cn(COURSE_PAGE_SECTION_CLASS, "order-5")}
                >
                  <ReviewsSection
                    averagesVariant="bars"
                    lang={lang}
                    instructor={displayName}
                    courseLabels={reviewCourseLabels}
                  />
                </section>
              </div>
            </div>

            <aside className="order-2 flex min-w-0 flex-col gap-3 pb-3 @4xl:col-start-2 @4xl:row-start-1 @4xl:w-[340px] @4xl:shrink-0 @4xl:pb-0">
              {showInstructorActions && (
                <Button variant="outline" asChild className="w-full">
                  <a
                    href={`https://scholars.nthu.edu.tw/esploro/search/researchers?query=${encodeURIComponent(name)}&page=1`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
                    {dict.course.instructor.research_portal}
                  </a>
                </Button>
              )}

              <div className="divide-y divide-border">
                <CourseDetailRow label={dict.course.instructor.departments}>
                  {departments.join(contentLang === "en" ? ", " : "、")}
                </CourseDetailRow>
                {allSemesters.length > 0 && (
                  <CourseDetailRow label={dict.course.module.offering_history}>
                    {academicYearRange(allSemesters)}{" "}
                    {dict.course.module.academic_years}・{allSemesters.length}{" "}
                    {dict.course.module.semesters_count}
                  </CourseDetailRow>
                )}
                {languages && (
                  <CourseDetailRow label={dict.course.module.stats.language}>
                    {languages}
                  </CourseDetailRow>
                )}
                {overallScore && (
                  <CourseDetailRow label={dict.course.instructor.average_grade}>
                    <span className="font-medium tabular-nums">
                      {overallScore.average.toFixed(
                        overallScore.type === "gpa" ? 2 : 1,
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {overallScore.type === "gpa"
                        ? dict.course.module.stats.gpa_scale
                        : dict.course.module.stats.percent_scale}
                      ・{overallScore.count} {dict.course.module.stats.classes}
                    </span>
                  </CourseDetailRow>
                )}
              </div>
            </aside>

            <nav className="hidden border-t border-border text-sm @4xl:col-start-2 @4xl:row-start-2 @4xl:block">
              <ul className="sticky top-4 list-none">
                <CourseTocItem
                  onNavigate={handleTocNavigate}
                  href="#instructor-offerings"
                  label={dict.course.instructor.offerings}
                >
                  {groups.length > 1 && (
                    <ul className="list-none pl-3 text-xs">
                      {groups.slice(0, 12).map((group) => {
                        const rawTitle = getInstructorModuleTitle(group, lang);
                        const label =
                          contentLang === "en"
                            ? decodeCourseText(rawTitle)
                            : localizeData(decodeCourseText(rawTitle));
                        return (
                          <CourseTocItem
                            key={group.key}
                            onNavigate={handleTocNavigate}
                            href={`#${moduleAnchorId(group.key)}`}
                            label={`${group.department} ${group.course} ${label}`}
                          />
                        );
                      })}
                    </ul>
                  )}
                </CourseTocItem>
                <CourseTocItem
                  onNavigate={handleTocNavigate}
                  href="#native-reviews"
                  label={dict.course.details.native_reviews.title}
                />
              </ul>
            </nav>
          </div>
        </div>
      </CoursePageContent>
    </CoursePageState>
  );
};

const InstructorPage = () => {
  const { lang: rawLang, name: rawName } = useParams<{
    lang: string;
    name: string;
  }>();
  return (
    <InstructorPageContent
      lang={rawLang === "en" ? "en" : rawLang === "zh-cn" ? "zh-cn" : "zh"}
      name={decodeInstructorRouteParam(rawName)}
    />
  );
};

export default InstructorPage;
