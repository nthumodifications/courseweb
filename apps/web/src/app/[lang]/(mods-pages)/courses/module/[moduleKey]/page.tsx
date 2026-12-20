import { useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
} from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import PrerequisiteBlock from "@/components/CourseDetails/PrerequisiteBlock";
import { usePrerequisiteGraphData } from "@/components/CourseDetails/usePrerequisiteGraphData";
import { CourseOfferingRow } from "@/components/Courses/CourseOfferingRow";
import {
  COURSE_PAGE_SECTION_CLASS,
  CoursePageErrorPage,
  CoursePageContent,
  CoursePageState,
  CourseTocItem,
} from "@/components/Courses/CoursePageFrame";
import { ModuleLoading } from "@/components/Courses/ModuleLoading";
import {
  ModuleBrief,
  ModuleDemand,
  ModuleInstructors,
  ModuleSeatHistory,
  ModuleStats,
  useModuleBrief,
  useModuleScores,
} from "@/components/Courses/ModuleInsights";
import { toPrettySemester } from "@/helpers/semester";
import { contentLanguage } from "@/helpers/contentLanguage";
import { useLocalizedZhData } from "@/hooks/useLocalizedZh";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { getFavouriteCourseConflicts } from "@/app/[lang]/(mods-pages)/courses/favouriteCourseConflicts";
import type { Semester } from "@/types/courses";
import type { Language } from "@/types/settings";
import {
  getModuleOfferings,
  getModuleVariant,
  getModuleInstructorSummaries,
  parseModuleKey,
  type ModuleAggregate,
  type ModuleHistory,
  type ModuleVariant,
} from "@/lib/modules";
import {
  getCapacityHistory,
  getDemandSeries,
  type ModuleScore,
} from "@/lib/module-insights";
import { normaliseInstructorName } from "@/lib/instructors";
import { decodeCourseText } from "@/lib/course-text";
import ReviewsSection from "@/components/Reviews/ReviewsSection";

const MODULE_STALE_TIME = 24 * 60 * 60 * 1000;

type Dictionary = ReturnType<typeof useDictionary>;

const decodeModuleKey = (value: string | undefined) => {
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const academicYearRange = (semesters: readonly string[]) => {
  const years = semesters.map((semester) => Number(semester.slice(0, 3)));
  const min = Math.min(...years);
  const max = Math.max(...years);
  return min === max ? `${min}` : `${min}–${max}`;
};

const VariantPicker = ({
  module,
  selectedVariant,
  lang,
  dict,
  onChange,
}: {
  module: ModuleAggregate;
  selectedVariant: ModuleVariant;
  lang: string;
  dict: Dictionary;
  onChange: (title: string) => void;
}) => {
  if (module.variants.length <= 1) return null;

  return (
    <div className="mt-2 flex min-w-0 items-center gap-3">
      <span className="shrink-0 text-xs text-muted-foreground">
        {dict.course.module.variant_count_prefix} {module.variants.length}{" "}
        {dict.course.module.variant_count_suffix}
      </span>
      <Select value={selectedVariant.titleKey} onValueChange={onChange}>
        <SelectTrigger
          id="module-title"
          className="h-auto min-h-10 min-w-0 flex-1 [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:text-left"
          aria-label={dict.course.module.variant_picker}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {module.variants.map((variant) => (
            <SelectItem
              key={variant.titleKey}
              value={variant.titleKey}
              className="h-auto whitespace-normal"
            >
              {contentLanguage(lang) === "en" ? variant.nameEn : variant.nameZh}
              ・{variant.semesters.length} {dict.course.module.semesters_count}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};

const OfferingList = ({
  variant,
  lang,
  dict,
  selectedInstructor,
  onClearInstructor,
  scoresByRawId,
  hasClash,
}: {
  variant: ModuleVariant;
  lang: string;
  dict: Dictionary;
  selectedInstructor: string | null;
  onClearInstructor: () => void;
  scoresByRawId: Map<string, ModuleScore>;
  hasClash: (offering: ModuleHistory["offerings"][number]) => boolean;
}) => {
  const localizeData = useLocalizedZhData();
  const [showAll, setShowAll] = useState(false);
  const groups = variant.history
    .slice()
    .reverse()
    .map((history) => ({
      ...history,
      offerings: history.offerings.filter(
        (offering) =>
          !selectedInstructor ||
          offering.teacher_zh?.includes(selectedInstructor) ||
          offering.teacher_en?.includes(selectedInstructor),
      ),
    }))
    .filter((history) => history.offerings.length > 0);
  const latestGroups = groups.slice(0, 4);
  const olderGroups = groups.slice(4);

  const renderGroup = (history: ModuleHistory) =>
    history.offerings.map((offering, index) => (
      <CourseOfferingRow
        key={offering.raw_id}
        offering={offering}
        lang={lang}
        dict={dict}
        showSemester={index === 0}
        score={scoresByRawId.get(offering.raw_id)}
        clash={hasClash(offering)}
      />
    ));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{dict.course.module.offering_details}</h3>
        {selectedInstructor && (
          <button
            type="button"
            onClick={onClearInstructor}
            className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary hover:bg-primary/20"
          >
            <span>{localizeData(selectedInstructor)}</span>
            <X className="size-3" aria-hidden="true" />
            <span className="sr-only">
              {dict.course.module.clear_instructor_filter}
            </span>
          </button>
        )}
      </div>
      <div className="divide-y divide-border">
        {latestGroups.map(renderGroup)}
        {showAll && olderGroups.map(renderGroup)}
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
              : `${dict.course.module.show_all} ${groups.length} ${dict.course.module.semesters_count}`}
          </span>
          <ChevronDown
            className={cn("size-4", showAll && "rotate-180")}
            aria-hidden="true"
          />
        </button>
      )}
    </div>
  );
};

const ModuleEmptyState = ({
  lang,
  dict,
  inDialog,
  pageTitle,
  errorTitle,
}: {
  lang: Language;
  dict: Dictionary;
  inDialog: boolean;
  pageTitle: string;
  errorTitle: string;
}) => (
  <CoursePageState
    lang={lang}
    dict={dict}
    inDialog={inDialog}
    title={pageTitle}
  >
    <ErrorState title={errorTitle} />
  </CoursePageState>
);

export const ModulePageContent = ({
  lang,
  moduleKey: rawModuleKey,
  inDialog = false,
  dialogSearch,
  onDialogSearchChange,
}: {
  lang: Language;
  moduleKey: string;
  inDialog?: boolean;
  dialogSearch?: string;
  onDialogSearchChange?: (search: URLSearchParams) => void;
}) => {
  const moduleKey = decodeModuleKey(rawModuleKey);
  const parsedModuleKey = parseModuleKey(moduleKey);
  const dict = useDictionary();
  const localizeData = useLocalizedZhData();
  const { getSemesterCourses } = useUserTimetable();
  const rootRef = useRef<HTMLDivElement>(null);
  const [pageSearchParams, setPageSearchParams] = useSearchParams();
  const [selectedInstructor, setSelectedInstructor] = useState<string | null>(
    null,
  );
  const searchParams = useMemo(
    () =>
      dialogSearch === undefined
        ? pageSearchParams
        : new URLSearchParams(dialogSearch),
    [dialogSearch, pageSearchParams],
  );
  const requestedTitle = searchParams.get("title");
  const {
    data: module,
    error,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ["module", moduleKey],
    queryFn: () => getModuleOfferings(moduleKey),
    enabled: Boolean(parsedModuleKey),
    staleTime: MODULE_STALE_TIME,
    gcTime: MODULE_STALE_TIME * 7,
  });
  const selectedVariant = module
    ? getModuleVariant(module, requestedTitle)
    : undefined;
  const scores = useModuleScores(selectedVariant);
  const { brief } = useModuleBrief(selectedVariant);
  const scoresByRawId = useMemo(() => {
    const map = new Map<string, ModuleScore>();
    for (const score of scores) {
      if (!map.has(score.raw_id)) map.set(score.raw_id, score);
    }
    return map;
  }, [scores]);

  const prerequisiteOfferings = selectedVariant?.offerings.filter((offering) =>
    offering.prerequisites?.trim(),
  );
  const prerequisiteOffering = prerequisiteOfferings?.at(-1);
  const prerequisiteTexts = prerequisiteOfferings?.map((offering) =>
    offering.prerequisites?.trim(),
  );
  const prerequisitesDiffer =
    prerequisiteTexts && new Set(prerequisiteTexts).size > 1;
  const { parsedPrerequisite, prerequisiteRows, prerequisiteGraph } =
    usePrerequisiteGraphData(prerequisiteOffering);

  const genericTitle = `${dict.course.module.title} | NTHUMods`;
  const moduleErrorTitle = error
    ? dict.common.load_error
    : dict.course.module.no_offerings;
  const renderState = (children: React.ReactNode) => (
    <CoursePageState
      lang={lang}
      dict={dict}
      inDialog={inDialog}
      title={genericTitle}
    >
      {children}
    </CoursePageState>
  );

  if (!moduleKey || !parsedModuleKey) {
    return (
      <ModuleEmptyState
        lang={lang}
        dict={dict}
        inDialog={inDialog}
        pageTitle={genericTitle}
        errorTitle={dict.course.module.invalid_key}
      />
    );
  }

  if (isLoading) {
    return renderState(<ModuleLoading />);
  }

  if (error || !module) {
    return (
      <CoursePageErrorPage
        lang={lang}
        dict={dict}
        inDialog={inDialog}
        pageTitle={genericTitle}
        error={Boolean(error)}
        title={moduleErrorTitle}
        retryLabel={dict.common.try_again}
        onRetry={() => void refetch()}
      />
    );
  }

  if (!selectedVariant) {
    return (
      <ModuleEmptyState
        lang={lang}
        dict={dict}
        inDialog={inDialog}
        pageTitle={genericTitle}
        errorTitle={dict.course.module.no_offerings}
      />
    );
  }

  const latestOffering = selectedVariant.offerings.at(-1)!;
  const pageName =
    contentLanguage(lang) === "en"
      ? decodeCourseText(latestOffering.name_en)
      : localizeData(decodeCourseText(latestOffering.name_zh));
  const hasPrerequisites = Boolean(
    prerequisiteOffering &&
      parsedPrerequisite &&
      prerequisiteGraph &&
      (prerequisiteGraph.requirements.length > 0 ||
        prerequisiteGraph.unlocks.length > 0),
  );
  const hasBrief = Boolean(brief);
  const hasDemand = getDemandSeries(selectedVariant.offerings).length >= 2;
  const hasSeatHistory =
    getCapacityHistory(selectedVariant.offerings).length >= 2;
  const reviewInstructors = [
    ...new Set(
      getModuleInstructorSummaries(selectedVariant)
        .map((entry) => normaliseInstructorName(entry.nameZh))
        .filter(Boolean),
    ),
  ];
  const reviewSemesterOptionsByInstructor = Object.fromEntries(
    reviewInstructors.map((instructor) => [
      instructor,
      [
        ...new Set(
          selectedVariant.offerings
            .filter((offering) =>
              (offering.teacher_zh ?? []).some(
                (teacher) => normaliseInstructorName(teacher) === instructor,
              ),
            )
            .map((offering) => offering.semester),
        ),
      ],
    ]),
  );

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

  const hasClash = (offering: ModuleHistory["offerings"][number]) =>
    getFavouriteCourseConflicts(
      offering,
      getSemesterCourses(offering.semester as Semester),
    ).length > 0;

  return (
    <CoursePageState
      lang={lang}
      dict={dict}
      inDialog={inDialog}
      title={`${pageName} ${module.department} ${module.course} | NTHUMods`}
      description={`${pageName} (${latestOffering.name_zh}) ${dict.course.module.history}`}
    >
      <CoursePageContent inDialog={inDialog}>
        <div ref={rootRef} className="@container min-w-0">
          <div className="grid min-w-0 pb-6 @4xl:grid-cols-[minmax(0,1fr)_340px] @4xl:grid-rows-[auto_1fr] @4xl:gap-x-10 @4xl:gap-y-3">
            <div className="contents @4xl:col-start-1 @4xl:row-span-2 @4xl:row-start-1 @4xl:flex @4xl:min-w-0 @4xl:flex-col">
              <header className="order-1 flex min-w-0 flex-col gap-1 pb-3 @4xl:order-none">
                <div className="text-sm font-medium text-muted-foreground">
                  {academicYearRange(selectedVariant.semesters)}{" "}
                  {dict.course.module.academic_years}・{module.department}{" "}
                  {module.course}
                </div>
                <h1 className="min-w-0 whitespace-normal font-bold text-xl">
                  {localizeData(decodeCourseText(latestOffering.name_zh))}
                </h1>
                {latestOffering.name_en && (
                  <p className="min-w-0 whitespace-normal text-sm text-muted-foreground">
                    {decodeCourseText(latestOffering.name_en)}
                  </p>
                )}
                <VariantPicker
                  module={module}
                  selectedVariant={selectedVariant}
                  lang={lang}
                  dict={dict}
                  onChange={(title) => {
                    const next = new URLSearchParams(searchParams);
                    next.set("title", title);
                    setSelectedInstructor(null);
                    if (inDialog && onDialogSearchChange) {
                      onDialogSearchChange(next);
                    } else {
                      setPageSearchParams(next, { replace: true });
                    }
                  }}
                />
              </header>

              <div className="contents @4xl:block @4xl:divide-y @4xl:divide-border @4xl:border-t @4xl:border-border">
                {hasBrief && (
                  <section
                    id="module-brief"
                    className={cn(COURSE_PAGE_SECTION_CLASS, "order-3")}
                  >
                    <ModuleBrief variant={selectedVariant} />
                  </section>
                )}
                {hasPrerequisites &&
                  prerequisiteOffering &&
                  parsedPrerequisite && (
                    <section
                      id="module-prerequisites"
                      className={cn(
                        COURSE_PAGE_SECTION_CLASS,
                        "order-4 flex flex-col gap-2",
                      )}
                    >
                      <h3 className="font-bold">
                        {dict.course.details.prerequesites}
                      </h3>
                      <PrerequisiteBlock
                        parsed={parsedPrerequisite}
                        course={prerequisiteOffering}
                        rows={prerequisiteRows}
                        lang={contentLanguage(lang)}
                        dict={dict}
                      />
                      {prerequisitesDiffer && (
                        <p className="text-sm text-muted-foreground">
                          {dict.course.details.prerequisite_based_on_offering.replace(
                            "{semester}",
                            toPrettySemester(prerequisiteOffering.semester),
                          )}
                        </p>
                      )}
                    </section>
                  )}
                {hasDemand && (
                  <section
                    id="module-demand"
                    className={cn(COURSE_PAGE_SECTION_CLASS, "order-5")}
                  >
                    <ModuleDemand variant={selectedVariant} />
                  </section>
                )}
                {hasSeatHistory && (
                  <section
                    id="module-seats"
                    className={cn(COURSE_PAGE_SECTION_CLASS, "order-6")}
                  >
                    <ModuleSeatHistory variant={selectedVariant} />
                  </section>
                )}
                <section
                  id="module-offerings"
                  className={cn(COURSE_PAGE_SECTION_CLASS, "order-7")}
                >
                  <OfferingList
                    variant={selectedVariant}
                    lang={lang}
                    dict={dict}
                    selectedInstructor={selectedInstructor}
                    onClearInstructor={() => setSelectedInstructor(null)}
                    scoresByRawId={scoresByRawId}
                    hasClash={hasClash}
                  />
                </section>
                <section
                  id="native-reviews"
                  className={cn(COURSE_PAGE_SECTION_CLASS, "order-8")}
                >
                  <ReviewsSection
                    averagesVariant="bars"
                    lang={lang}
                    moduleKey={moduleKey}
                    instructors={reviewInstructors}
                    semesterOptions={selectedVariant.semesters}
                    semesterOptionsByInstructor={
                      reviewSemesterOptionsByInstructor
                    }
                    allowInstructorFilter
                  />
                </section>
              </div>
            </div>

            <aside className="order-2 flex min-w-0 flex-col gap-3 pb-3 @4xl:col-start-2 @4xl:row-start-1 @4xl:w-[340px] @4xl:shrink-0 @4xl:pb-0">
              <ModuleStats variant={selectedVariant} scores={scores} />
              <ModuleInstructors
                variant={selectedVariant}
                scores={scores}
                lang={lang}
                selected={selectedInstructor}
                onSelect={setSelectedInstructor}
              />
            </aside>

            <nav className="hidden border-t border-border text-sm @4xl:col-start-2 @4xl:row-start-2 @4xl:block">
              <ul className="sticky top-4 list-none">
                {hasBrief && (
                  <CourseTocItem
                    onNavigate={handleTocNavigate}
                    href="#module-brief"
                    label={dict.course.module.brief}
                  />
                )}
                {hasPrerequisites && (
                  <CourseTocItem
                    onNavigate={handleTocNavigate}
                    href="#module-prerequisites"
                    label={dict.course.details.prerequesites}
                  />
                )}
                {hasDemand && (
                  <CourseTocItem
                    onNavigate={handleTocNavigate}
                    href="#module-demand"
                    label={dict.course.module.demand.title}
                  />
                )}
                {hasSeatHistory && (
                  <CourseTocItem
                    onNavigate={handleTocNavigate}
                    href="#module-seats"
                    label={dict.course.module.seat_history}
                  />
                )}
                <CourseTocItem
                  onNavigate={handleTocNavigate}
                  href="#module-offerings"
                  label={dict.course.module.offering_details}
                />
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

const ModulePage = () => {
  const { lang: rawLang, moduleKey: rawModuleKey } = useParams<{
    lang: string;
    moduleKey: string;
  }>();
  return (
    <ModulePageContent
      lang={rawLang === "en" ? "en" : rawLang === "zh-cn" ? "zh-cn" : "zh"}
      moduleKey={rawModuleKey ?? ""}
    />
  );
};

export default ModulePage;
