import { format, isValid } from "date-fns";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
} from "lucide-react";
import { Helmet } from "react-helmet-async";
import DownloadSyllabus from "./DownloadSyllabus";
import SyllabusSummary from "./SyllabusSummary";
import PrerequisiteBlock from "./PrerequisiteBlock";
import { Fade, Button, ErrorState, Badge, cn } from "@courseweb/ui";
import { toPrettySemester } from "@/helpers/semester";
import { getGECType, getFormattedClassCode } from "@/helpers/courses";
import { Fragment, Suspense, useEffect, useRef, type ReactNode } from "react";
import { trackEvent } from "@/lib/analytics";
import { Language } from "@/types/settings";
import { contentLanguage, intlLocale } from "@/helpers/contentLanguage";
import { sanitizeCourseHtml } from "@/lib/sanitizeHtml";
import ShareCourseButton from "./ShareCourseButton";
import client from "@/config/api";
import useDictionary from "@/dictionaries/useDictionary";
import { useQuery } from "@tanstack/react-query";
import { lazyWithRetry } from "@/lib/chunk-recovery";
import CourseDetailsSkeleton from "./CourseDetailsSkeleton";
import {
  CourseDialogLink,
  useCourseLink,
} from "@/components/Courses/CourseDialog";
import { ModuleTermAvailability } from "@/components/Courses/ModuleTermAvailability";
import { InstructorLink } from "@/components/Courses/InstructorLink";
import {
  getModuleHistory,
  getModuleHistoryVariant,
  safeCreateModuleKey,
} from "@/lib/modules";
import { cleanSyllabusFields } from "@/lib/syllabus-text";
import { CourseOverrideChance } from "./CourseOverrideChance";
import EnrollmentHistoryChart from "./EnrollmentHistoryChart";
import { serializeJsonLd } from "@/lib/seo";
import { usePrerequisiteGraphData } from "./usePrerequisiteGraphData";
import CourseGradeStatistics, {
  type CourseGradeStatisticsResponse,
} from "./CourseGradeStatistics";
import CourseOverallGradeSummary, {
  hasCourseOverallGradeSummary,
} from "./CourseOverallGradeSummary";
import {
  courseCodeFromRawId,
  courseStatisticsKey,
  formatCourseStatistics,
} from "./courseGradeStatisticsLogic";
import {
  normalizePttReview,
  parsePttResponse,
  type PttReview,
} from "@/lib/ptt";
import { useLocalizedZhData } from "@/hooks/useLocalizedZh";
import {
  CourseDetailSection,
  type CourseDetailSectionId,
} from "./courseDetailSections";
import ReviewsSection from "@/components/Reviews/ReviewsSection";
import { normaliseInstructorName } from "@/lib/instructors";
import { parseCourseAudienceTags } from "@courseweb/shared";
import { CourseAudienceTagBadges } from "./CourseAudienceTags";
import ClampedSyllabusDescription from "./ClampedSyllabusDescription";
import MiniTimetable from "@/components/Courses/MiniTimetable";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import type { TimetabledCourse } from "@/helpers/timetable";
import { getFavouriteCourseConflicts } from "@/app/[lang]/(mods-pages)/courses/favouriteCourseConflicts";
import { decodeCourseText } from "@/lib/course-text";
import { isEnglishCourseLanguage } from "@/lib/course-language";
import { getCourseStaleDays } from "@/lib/course-staleness";
import {
  getOpenEnrollmentRestriction,
  hasCourseWeekTag,
  hasNoExtraSelectionTag,
  hasPriorityRestriction,
} from "@/lib/course-detail-text";
import ShortNameContributeForm from "./ShortNameContributeForm";
import { buildSyllabusPdfUrl } from "./syllabusPdfUrl";

const PDFViewerDynamic = lazyWithRetry(
  () => import("@/components/CourseDetails/PDFViewer"),
);
const SelectCourseButtonDynamic = lazyWithRetry(
  () => import("@/components/Courses/SelectCourseButton"),
);

type CourseStatisticsApi = {
  contribute: {
    grades: {
      ":courseCode": {
        $get: (args: { param: { courseCode: string } }) => Promise<{
          ok: boolean;
          json: () => Promise<CourseGradeStatisticsResponse>;
        }>;
      };
    };
  };
};

type CleanSyllabusDescription = ReturnType<
  typeof cleanSyllabusFields
>["content"];

export {
  COURSE_DETAIL_SECTION_IDS,
  COURSE_DETAIL_DIALOG_EXCLUDED_SECTION_IDS,
  getCourseDetailDialogSectionIds,
} from "./courseDetailSections";

export const buildCourseProviderJsonLd = (providerAlternateName: string) => ({
  "@type": "EducationalOrganization",
  name: "National Tsing Hua University",
  alternateName: providerAlternateName,
  url: "https://www.nthu.edu.tw",
});

const sectionClass = "min-w-0 border-t border-border py-5 @4xl:border-t-0";
const pillClass =
  "inline-flex h-[22px] items-center rounded-full px-2 text-xs font-medium";
const tagClass = "inline-block rounded px-1.5 py-0.5 text-xs";

const DetailRow = ({
  label,
  children,
  id,
  wideLabel = false,
  stacked = false,
}: {
  label: string;
  children: ReactNode;
  id?: string;
  wideLabel?: boolean;
  stacked?: boolean;
}) => (
  <div
    id={id}
    className={cn(
      "flex gap-3 py-2",
      stacked && "flex-col gap-2 @4xl:flex-row @4xl:gap-3",
    )}
  >
    <div
      className={cn(
        "shrink-0 text-xs text-muted-foreground",
        wideLabel ? "w-[72px]" : "w-10",
      )}
    >
      {label}
    </div>
    <div className="min-w-0 flex-1 text-sm">{children}</div>
  </div>
);

const getTimeVenuePairs = ({
  times,
  venues,
}: Pick<TimetabledCourse, "times" | "venues">) =>
  Array.from(
    { length: Math.max(1, times?.length ?? 0, venues?.length ?? 0) },
    (_, index) => ({
      time: times?.[index]?.trim(),
      venue: venues?.[index]?.trim(),
    }),
  );

const formatUpdatedAt = (value?: string | null) => {
  const date = new Date(value ?? 0);
  return isValid(date) ? format(date, "yyyy-MM-dd HH:mm") : "—";
};

type MembershipSectionId = Extract<
  CourseDetailSectionId,
  | "compulsory-membership"
  | "elective-membership"
  | "first-specialization-membership"
  | "second-specialization-membership"
  | "cross-discipline-membership"
>;

const CourseMembershipSection = ({
  id,
  title,
  values,
  filterKey,
  lang,
  formatValue,
}: {
  id: MembershipSectionId;
  title: string;
  values: readonly string[];
  filterKey: string;
  lang: string;
  formatValue?: (value: string) => ReactNode;
}) =>
  values.length > 0 && (
    <CourseDetailSection id={id} className="block">
      <DetailRow wideLabel label={title}>
        <div className="flex flex-row gap-2 flex-wrap">
          {values.map((value, index) => (
            <CourseDialogLink
              key={index}
              to={`/${lang}/courses?nthu_courses%5BrefinementList%5D%5B${filterKey}%5D%5B0%5D=${encodeURIComponent(value)}`}
            >
              <Badge variant="outline">
                {formatValue ? formatValue(value) : value}
              </Badge>
            </CourseDialogLink>
          ))}
        </div>
      </DetailRow>
    </CourseDetailSection>
  );

const renderSyllabusDescription = (
  content: CleanSyllabusDescription,
  hasFile: boolean,
  courseId: string,
): React.ReactNode => {
  if (content.text) {
    if (content.sections.length > 1) {
      return content.sections.map((section, index) => (
        <Fragment key={`${section.key}-${section.title}-${index}`}>
          {index > 0 ? "\n" : null}
          {section.title ? (
            <>
              <span className="font-bold">{section.title}</span>
              {"\n"}
            </>
          ) : null}
          {section.body}
        </Fragment>
      ));
    }
    return content.text;
  }

  if (!hasFile) return null;
  return (
    <div className="flex flex-col gap-2">
      <DownloadSyllabus courseId={courseId} />
      <Suspense fallback={null}>
        <PDFViewerDynamic
          file={buildSyllabusPdfUrl(
            import.meta.env.VITE_SUPABASE_URL,
            courseId,
          )}
        />
      </Suspense>
    </div>
  );
};

const TOCNavItem = ({
  href,
  children,
  label,
  active,
  onNavigate,
}: {
  href: string;
  children?: React.ReactNode;
  label: string;
  active?: boolean;
  onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}) => {
  return (
    <li className="pt-2">
      <a
        href={href}
        onClick={onNavigate}
        className={`inline-block no-underline transition-colors hover:text-foreground ${active ? "font-medium text-foreground" : "text-muted-foreground"}`}
      >
        {label}
      </a>
      {children}
    </li>
  );
};

const CourseDetailContainer = ({
  lang,
  courseId,
  bottomAware = false,
  modal = false,
  courseChanges,
  hasCourseChanges = false,
}: {
  lang: Language;
  courseId: string;
  bottomAware?: boolean;
  modal?: boolean;
  courseChanges?: ReactNode;
  hasCourseChanges?: boolean;
}) => {
  const dict = useDictionary();
  const localizeData = useLocalizedZhData();
  const { openCourse } = useCourseLink();
  const {
    semester: timetableSemester,
    getSemesterCourses,
    isCourseSelected,
    colorMap,
  } = useUserTimetable();
  const courseStatisticsClient = client as unknown as CourseStatisticsApi;

  // Use React Query to fetch the course data
  const {
    data: course,
    isLoading,
    error,
    refetch: refetchCourse,
  } = useQuery({
    queryKey: ["course", courseId, "syllabus"],
    queryFn: async () => {
      const res = await client.course[":courseId"].syllabus.$get({
        param: { courseId },
      });
      if (!res.ok) throw new Error("Failed to load course");
      return res.json();
    },
  });

  const detailsRootRef = useRef<HTMLDivElement>(null);
  const trackedCourseIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!course?.raw_id || trackedCourseIdRef.current === course.raw_id) return;
    trackedCourseIdRef.current = course.raw_id;
    trackEvent("view_item", {
      item_id: course.raw_id,
      item_name: course.name_zh || course.name_en || course.raw_id,
      item_category: "course",
      item_category2: course.department,
      open_mode: modal ? "dialog" : "page",
      semester: course.semester,
    });
  }, [
    course?.raw_id,
    course?.name_zh,
    course?.name_en,
    course?.department,
    course?.semester,
    modal,
  ]);

  const { parsedPrerequisite, hasStructuredPrerequisites, prerequisiteRows } =
    usePrerequisiteGraphData(course);

  // Use React Query for reviews
  const { data: reviews = [] } = useQuery({
    queryKey: ["course", courseId, "ptt", 2],
    queryFn: async () => {
      const res = await client.course[":courseId"].ptt.$get({
        param: { courseId },
      });
      if (!res.ok) throw new Error("Failed to load course reviews");
      const payload = (await res.json()) as unknown;
      return Array.isArray(payload) ? payload.map(parsePttResponse) : [];
    },
    select: (data: PttReview[]) => data.map(normalizePttReview),
    enabled: !!course, // Only fetch if course data is available
  });

  // Use React Query for related courses
  const {
    data: otherClasses = [],
    error: relatedError,
    refetch: refetchRelated,
  } = useQuery({
    queryKey: ["course", courseId, "related"],
    queryFn: async () => {
      const res = await client.course[":courseId"].related.$get({
        param: { courseId },
      });
      if (!res.ok) throw new Error("Failed to load related courses");
      return res.json();
    },
    enabled: !!course, // Only fetch if course data is available
  });

  const {
    data: contributedGradeStatistics,
    error: contributedGradeStatisticsError,
  } = useQuery<CourseGradeStatisticsResponse>({
    queryKey: ["course", courseId, "contributed-grade-statistics"],
    queryFn: async () => {
      const res = await courseStatisticsClient.contribute.grades[
        ":courseCode"
      ].$get({
        param: {
          courseCode: courseCodeFromRawId(course!.raw_id),
        },
      });
      if (!res.ok) throw new Error("Failed to load course grade statistics");
      return (await res.json()) as CourseGradeStatisticsResponse;
    },
    enabled: !!course,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  // Which terms this course runs in, across every semester on record.
  const moduleKey = course
    ? safeCreateModuleKey(course.department, course.course)
    : "";
  const { data: moduleHistory } = useQuery({
    queryKey: ["module-history", moduleKey],
    queryFn: () => getModuleHistory(moduleKey),
    enabled: Boolean(moduleKey),
    staleTime: 7 * 24 * 60 * 60 * 1000,
    retry: false,
  });
  const moduleVariant =
    course && moduleHistory
      ? getModuleHistoryVariant(moduleHistory, course.name_zh)
      : undefined;
  const syllabus = cleanSyllabusFields(course?.course_syllabus);
  const seoCourseName =
    lang === "en"
      ? course?.name_en || course?.name_zh || ""
      : course?.name_zh
        ? localizeData(course.name_zh)
        : "";
  const seoAlternateName = lang === "en" ? course?.name_zh : course?.name_en;
  const seoInstructors =
    (lang === "en"
      ? course?.teacher_en
      : course?.teacher_zh?.map(localizeData)
    )?.join(dict.course.details.seo.instructor_separator) ?? "";
  const seoSemester = course ? toPrettySemester(course.semester) : "";
  const fillSeo = (template: string) =>
    template
      .replace("{department}", course?.department ?? "")
      .replace("{course}", seoCourseName)
      .replace("{courseEn}", course?.name_en ?? "")
      .replace("{instructors}", seoInstructors)
      .replace("{semester}", seoSemester);
  const encodedCourseId = course ? encodeURIComponent(course.raw_id) : "";
  const courseCanonicalUrl = `https://nthumods.com/${lang}/courses/${encodedCourseId}`;

  // Dynamic SEO metadata for course detail pages (full-page view only)
  const courseJsonLd =
    !modal && course
      ? {
          "@context": "https://schema.org",
          "@type": "Course",
          name: seoCourseName,
          alternateName: seoAlternateName,
          description:
            syllabus.brief ??
            fillSeo(dict.course.details.seo.course_description),
          provider: buildCourseProviderJsonLd(
            dict.course.details.seo.provider_alternate_name,
          ),
          instructor: (course.teacher_zh ?? []).map((t) => ({
            "@type": "Person",
            name: t,
          })),
          courseCode: `${course.department} ${course.course}-${course.class}`,
          educationalLevel: "University",
          inLanguage: intlLocale(lang),
          url: courseCanonicalUrl,
          offers: {
            "@type": "Offer",
            price: "0",
            priceCurrency: "TWD",
            availability: "https://schema.org/InStock",
          },
        }
      : null;

  const breadcrumbData =
    !modal && course
      ? [
          {
            name: dict.course.details.seo.home,
            url: `https://nthumods.com/${lang}`,
          },
          {
            name: dict.course.details.seo.course_breadcrumb,
            url: `https://nthumods.com/${lang}/courses`,
          },
          {
            name: course.department,
            url: `https://nthumods.com/${lang}/courses?department=${encodeURIComponent(course.department)}`,
          },
          {
            name: localizeData(course.name_zh),
            url: courseCanonicalUrl,
          },
        ]
      : null;

  const breadcrumbJsonLd = breadcrumbData
    ? {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: breadcrumbData.map((item, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: item.name,
          item: item.url,
        })),
      }
    : null;

  const webPageJsonLd =
    !modal && course
      ? {
          "@context": "https://schema.org",
          "@type": "WebPage",
          name: `${seoCourseName} | NTHUMods`,
          description: fillSeo(dict.course.details.seo.page_description),
          url: courseCanonicalUrl,
          inLanguage: intlLocale(lang),
          isPartOf: { "@type": "WebSite", url: "https://nthumods.com" },
        }
      : null;

  // Handle loading state
  if (isLoading) {
    return <CourseDetailsSkeleton />;
  }

  // Handle error state
  if (error) {
    return (
      <>
        {!modal && (
          <Helmet>
            <meta name="robots" content="noindex, nofollow" />
            <meta name="googlebot" content="noindex, nofollow" />
          </Helmet>
        )}
        <div className="px-4">
          <ErrorState
            title={dict.common.load_error}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => void refetchCourse()}
              >
                {dict.common.try_again}
              </Button>
            }
          />
        </div>
      </>
    );
  }

  if (!course) {
    return (
      <div className="px-4">
        <ErrorState
          title={dict.course.details.not_found}
          action={
            <CourseDialogLink to="../">
              <Button size="sm" variant="outline">
                <ChevronLeft /> {dict.common.back}
              </Button>
            </CourseDialogLink>
          }
        />
      </div>
    );
  }

  const missingSyllabus = course.course_syllabus == null;
  const bilingualNamesAreAligned =
    (course.teacher_zh?.length ?? 0) === (course.teacher_en?.length ?? 0);
  const audienceTags = parseCourseAudienceTags({
    note: course.note,
    restrictions: course.restrictions,
  });
  const teacherByCourse = new Map<string, readonly string[]>();
  for (const offering of [course, ...otherClasses]) {
    teacherByCourse.set(
      courseStatisticsKey(offering.semester, offering.raw_id),
      offering.teacher_zh ?? [],
    );
  }

  const { details, tags } = dict.course;
  const restrictions = course.restrictions?.trim() ?? "";
  const note = course.note?.trim();
  const priority = hasPriorityRestriction(restrictions);
  const openRestriction = getOpenEnrollmentRestriction(restrictions);
  const hasEnrolmentNotes = Boolean(
    restrictions || note || course.prerequisites || audienceTags.length,
  );
  const hasSyllabusFile = course.course_syllabus?.has_file ?? false;
  const keywords = syllabus.keywords ?? [];
  const hasOverallGrades = hasCourseOverallGradeSummary(
    contributedGradeStatistics?.statistics,
    contributedGradeStatisticsError,
  );
  const hasHistoricalGrades =
    !contributedGradeStatisticsError &&
    formatCourseStatistics(contributedGradeStatistics?.statistics ?? [])
      .length > 0;
  const hasGrades = Boolean(
    course.course_scores || hasOverallGrades || hasHistoricalGrades,
  );
  const hasMembership = [
    course.compulsory_for,
    course.elective_for,
    course.first_specialization,
    course.second_specialization,
    course.cross_discipline,
  ].some((values) => values?.length);
  const staleDays = getCourseStaleDays(
    course.updated_at,
    course.semester,
    new Date(),
  );
  const currentCourses = getSemesterCourses(timetableSemester);
  const getClashingCourse = (
    offering: TimetabledCourse & { semester: string },
  ) =>
    offering.semester === timetableSemester
      ? getFavouriteCourseConflicts(offering, currentCourses)[0]
      : undefined;
  const conflict = getClashingCourse(course);
  const relatedGroups = new Map<string, typeof otherClasses>();
  for (const offering of otherClasses) {
    const group = relatedGroups.get(offering.semester);
    if (group) group.push(offering);
    else relatedGroups.set(offering.semester, [offering]);
  }
  const relatedBySemester = [...relatedGroups];
  const remaining =
    course.capacity != null && course.capacity > 0
      ? course.capacity - course.enrolled
      : null;
  const english = isEnglishCourseLanguage(course.language);
  const geCore = getGECType(course.ge_type ?? "");
  const geTarget = course.ge_target?.trim();
  const generalEducation = [
    geCore && `${tags.general_education_core} ${geCore}`,
    geTarget &&
      `${localizeData(decodeCourseText(geTarget))} ${tags.general_education}`,
  ].filter(Boolean);
  const noExtraSelection = Boolean(
    course.no_extra_selection || hasNoExtraSelectionTag(course.tags),
  );
  const courseTags = [
    {
      text:
        course.closed_mark &&
        localizeData(decodeCourseText(course.closed_mark)),
      alert: true,
    },
    { text: course.tags.includes("X-Class") && tags.x_class, alert: true },
    { text: noExtraSelection && details.no_extra_selection, alert: true },
    {
      text: hasCourseWeekTag(course.tags, 16) && tags.sixteen_weeks,
      alert: false,
    },
    {
      text: hasCourseWeekTag(course.tags, 18) && tags.eighteen_weeks,
      alert: false,
    },
  ].filter(({ text }) => Boolean(text));

  // In the dialog the page doesn't scroll, so scroll the target inside the dialog instead of jumping the URL hash.
  const handleTocNavigate = modal
    ? (event: React.MouseEvent<HTMLAnchorElement>) => {
        const href = event.currentTarget.getAttribute("href");
        if (!href?.startsWith("#")) return;
        const target = detailsRootRef.current?.querySelector(href);
        if (!target) return;
        event.preventDefault();
        target.scrollIntoView({ block: "start" });
      }
    : undefined;

  return (
    <Fade>
      {!modal && course && (
        <Helmet>
          <title>{fillSeo(dict.course.details.seo.title)}</title>
          <meta
            name="description"
            content={fillSeo(dict.course.details.seo.description)}
          />
          <link rel="canonical" href={courseCanonicalUrl} />
          <link
            rel="alternate"
            hrefLang="zh-TW"
            href={`https://nthumods.com/zh/courses/${encodedCourseId}`}
          />
          <link
            rel="alternate"
            hrefLang="en"
            href={`https://nthumods.com/en/courses/${encodedCourseId}`}
          />
          <link
            rel="alternate"
            hrefLang="zh-CN"
            href={`https://nthumods.com/zh-cn/courses/${encodedCourseId}`}
          />
          <link
            rel="alternate"
            hrefLang="x-default"
            href={`https://nthumods.com/zh/courses/${encodedCourseId}`}
          />
          <meta
            property="og:title"
            content={fillSeo(dict.course.details.seo.open_graph_title)}
          />
          <meta
            property="og:description"
            content={fillSeo(dict.course.details.seo.open_graph_description)}
          />
          <meta property="og:url" content={courseCanonicalUrl} />
          <meta name="twitter:card" content="summary" />
          <meta
            name="twitter:title"
            content={fillSeo(dict.course.details.seo.open_graph_title)}
          />
          <meta
            name="twitter:description"
            content={fillSeo(dict.course.details.seo.twitter_description)}
          />
          {courseJsonLd && (
            <script type="application/ld+json">
              {serializeJsonLd(
                [courseJsonLd, breadcrumbJsonLd, webPageJsonLd].filter(Boolean),
              )}
            </script>
          )}
        </Helmet>
      )}

      <div ref={detailsRootRef} className="@container min-w-0">
        <div className="grid min-w-0 pb-20 @4xl:grid-cols-[minmax(0,1fr)_340px] @4xl:grid-rows-[auto_auto_auto_1fr] @4xl:gap-x-10 @4xl:gap-y-3 @4xl:pb-6">
          <div className="contents @4xl:col-start-1 @4xl:row-span-4 @4xl:row-start-1 @4xl:flex @4xl:min-w-0 @4xl:flex-col">
            <CourseDetailSection id="header">
              <div className="order-1 flex min-w-0 flex-col gap-1 pb-3 @4xl:order-none">
                <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-muted-foreground">
                  <span>
                    {toPrettySemester(course.semester)} {details.semester}・
                    {`${course.department} ${course.course}-${course.class}`}
                  </span>
                  {staleDays !== null && (
                    <span
                      title={course.updated_at ?? undefined}
                      className={cn(
                        pillClass,
                        "gap-1 bg-destructive/10 text-destructive",
                      )}
                    >
                      <AlertTriangle aria-hidden="true" className="size-3" />
                      {details.stale_data.replace("{days}", String(staleDays))}
                    </span>
                  )}
                </div>
                <h1 className="flex min-w-0 flex-row flex-wrap gap-1 font-bold text-xl">
                  <span className="min-w-0 whitespace-normal">
                    {localizeData(course.name_zh)}
                  </span>
                  <span className="text-base font-medium">
                    {course.teacher_zh?.map((displayName, index) => (
                      <Fragment key={`${displayName}-${index}`}>
                        {index > 0 ? "," : ""}
                        <InstructorLink
                          lang={contentLanguage(lang)}
                          name={course.teacher_zh?.[index] ?? ""}
                        >
                          {localizeData(displayName)}
                        </InstructorLink>
                      </Fragment>
                    ))}
                  </span>
                </h1>
                <p className="text-sm text-muted-foreground">
                  <span className="min-w-0 whitespace-normal">
                    {course.name_en}
                  </span>
                  {course.name_en &&
                    Boolean(course.teacher_en?.length) &&
                    " - "}
                  <span>
                    {course.teacher_en?.map((displayName, index) => (
                      <Fragment key={`${displayName}-${index}`}>
                        {index > 0 ? "," : ""}
                        <InstructorLink
                          lang={contentLanguage(lang)}
                          name={
                            bilingualNamesAreAligned
                              ? (course.teacher_zh?.[index] ?? "")
                              : ""
                          }
                        >
                          {displayName}
                        </InstructorLink>
                      </Fragment>
                    ))}
                  </span>
                </p>
                {(moduleKey || course) && (
                  <ShortNameContributeForm
                    {...(moduleKey
                      ? { moduleKey }
                      : { courseCode: courseCodeFromRawId(course!.raw_id) })}
                    language={contentLanguage(lang) === "en" ? "en" : "zh"}
                  />
                )}
              </div>
            </CourseDetailSection>

            <div className="contents @4xl:block @4xl:divide-y @4xl:divide-border @4xl:border-t @4xl:border-border">
              {hasEnrolmentNotes && (
                <section
                  id="before-enrol"
                  className={cn(sectionClass, "order-3")}
                >
                  <h3 className="mb-2 font-bold">{details.before_enrol}</h3>
                  <div className="divide-y divide-border">
                    {Boolean(restrictions || audienceTags.length) && (
                      <CourseDetailSection id="restrictions" className="block">
                        <DetailRow label={details.restriction_label}>
                          {restrictions && <p>{localizeData(restrictions)}</p>}
                          {(priority ||
                            openRestriction ||
                            audienceTags.length > 0) && (
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {priority && (
                                <span
                                  className={cn(
                                    pillClass,
                                    "bg-primary/10 text-primary",
                                  )}
                                >
                                  {details.priority}
                                </span>
                              )}
                              {openRestriction && (
                                <span className={cn(pillClass, "bg-muted")}>
                                  {openRestriction}
                                </span>
                              )}
                              <CourseAudienceTagBadges tags={audienceTags} />
                            </div>
                          )}
                        </DetailRow>
                      </CourseDetailSection>
                    )}
                    {note && (
                      <CourseDetailSection id="remarks" className="block">
                        <DetailRow label={details.remarks}>
                          <p className="font-medium">{localizeData(note)}</p>
                        </DetailRow>
                      </CourseDetailSection>
                    )}
                    {course.prerequisites && (
                      <CourseDetailSection id="prerequisites" className="block">
                        <DetailRow
                          id="prerequesites"
                          label={details.prerequesites}
                          stacked
                        >
                          {hasStructuredPrerequisites && parsedPrerequisite ? (
                            <>
                              <PrerequisiteBlock
                                parsed={parsedPrerequisite}
                                course={course}
                                rows={prerequisiteRows}
                                lang={contentLanguage(lang)}
                                dict={dict}
                              />
                              <details>
                                <summary className="cursor-pointer text-sm text-muted-foreground">
                                  {dict.course.details.prerequisite_original}
                                </summary>
                                <div
                                  className="mt-2 whitespace-pre-line text-sm"
                                  dangerouslySetInnerHTML={{
                                    __html: sanitizeCourseHtml(
                                      course.prerequisites,
                                    ),
                                  }}
                                />
                              </details>
                            </>
                          ) : (
                            <div
                              className="whitespace-pre-line text-sm"
                              dangerouslySetInnerHTML={{
                                __html: sanitizeCourseHtml(
                                  course.prerequisites,
                                ),
                              }}
                            />
                          )}
                        </DetailRow>
                      </CourseDetailSection>
                    )}
                  </div>
                </section>
              )}

              {!missingSyllabus && (
                <section id="syllabus" className={cn(sectionClass, "order-5")}>
                  <div className="mb-2 grid grid-cols-[1fr_auto] items-center gap-2">
                    <h3 className="font-bold">{details.syllabus_title}</h3>
                    <CourseDetailSection id="syllabus-summary">
                      <SyllabusSummary courseId={course.raw_id} inHeading />
                    </CourseDetailSection>
                  </div>
                  <div className="divide-y divide-border">
                    {syllabus.brief && (
                      <CourseDetailSection
                        id="syllabus-brief"
                        className="block"
                      >
                        <DetailRow id="brief" label={details.brief}>
                          <p className="whitespace-pre-line">
                            {syllabus.brief}
                          </p>
                        </DetailRow>
                      </CourseDetailSection>
                    )}
                    {(syllabus.content.text || hasSyllabusFile) && (
                      <CourseDetailSection
                        id="syllabus-description"
                        className="block"
                      >
                        <DetailRow
                          id="description"
                          label={details.syllabus_content}
                        >
                          {syllabus.content.text ? (
                            <ClampedSyllabusDescription key={course.raw_id}>
                              {renderSyllabusDescription(
                                syllabus.content,
                                hasSyllabusFile,
                                course.raw_id,
                              )}
                            </ClampedSyllabusDescription>
                          ) : (
                            renderSyllabusDescription(
                              syllabus.content,
                              hasSyllabusFile,
                              course.raw_id,
                            )
                          )}
                        </DetailRow>
                      </CourseDetailSection>
                    )}
                    {keywords.length > 0 && (
                      <DetailRow label={details.keywords}>
                        <div className="flex flex-wrap gap-1">
                          {keywords.map((keyword, index) => (
                            <span
                              className={cn(tagClass, "bg-muted")}
                              key={index}
                            >
                              {keyword}
                            </span>
                          ))}
                        </div>
                      </DetailRow>
                    )}
                  </div>
                </section>
              )}

              {moduleKey && (
                <section className={cn(sectionClass, "order-6")}>
                  <CourseDetailSection id="native-reviews">
                    <ReviewsSection
                      averagesVariant="bars"
                      lang={lang}
                      moduleKey={moduleKey}
                      prioritizeInstructors
                      instructors={(course.teacher_zh ?? []).map(
                        normaliseInstructorName,
                      )}
                      semesterOptions={
                        [course, ...otherClasses]
                          .filter((offering) =>
                            (offering.teacher_zh ?? []).some((teacher) =>
                              course.teacher_zh?.some(
                                (courseTeacher) =>
                                  normaliseInstructorName(courseTeacher) ===
                                  normaliseInstructorName(teacher),
                              ),
                            ),
                          )
                          .map((offering) => offering.semester) ?? []
                      }
                      livePttReviews={reviews}
                    />
                  </CourseDetailSection>
                </section>
              )}

              {hasGrades && (
                <section
                  id="grades"
                  className={cn(sectionClass, "order-7 flex flex-col gap-4")}
                >
                  <h3 className="font-bold">{details.grades_title}</h3>
                  {(course.course_scores || hasOverallGrades) && (
                    <div className="flex flex-wrap gap-6">
                      <CourseDetailSection id="current-scores">
                        {course.course_scores && (
                          <div className="flex flex-col">
                            <h3
                              className="text-xs text-muted-foreground"
                              id="scores"
                            >
                              {details.this_class_scores}
                            </h3>
                            <p className="text-sm">
                              <span className="font-bold">
                                {dict.course.details.average}
                                {
                                  dict.course.details.score_types[
                                    course.course_scores.type as
                                      | "gpa"
                                      | "percent"
                                  ]
                                }
                                :
                              </span>{" "}
                              {course.course_scores.average}
                            </p>
                            <p className="text-sm">
                              <span className="font-bold">
                                {dict.course.details.standard_deviation}:
                              </span>{" "}
                              {course.course_scores.std_dev}
                            </p>
                          </div>
                        )}
                      </CourseDetailSection>
                      {hasOverallGrades && (
                        <CourseDetailSection id="overall-grade-summary">
                          <CourseOverallGradeSummary
                            compact
                            statistics={contributedGradeStatistics?.statistics}
                            error={contributedGradeStatisticsError}
                            copy={{
                              title: dict.course.details.overall_grade_summary,
                              average: dict.course.details.average,
                              enrollmentSummary:
                                dict.course.details
                                  .overall_grade_summary_enrollment,
                              trendUp:
                                dict.course.details
                                  .overall_grade_summary_trend_up,
                              trendDown:
                                dict.course.details
                                  .overall_grade_summary_trend_down,
                              trendFlat:
                                dict.course.details
                                  .overall_grade_summary_trend_flat,
                              gpaScale:
                                dict.course.details.past_grade_statistics_gpa,
                              percentScale:
                                dict.course.details
                                  .past_grade_statistics_percent,
                              source:
                                dict.course.details
                                  .overall_grade_summary_source,
                            }}
                          />
                        </CourseDetailSection>
                      )}
                    </div>
                  )}
                  <CourseDetailSection id="historical-grade-statistics">
                    <CourseGradeStatistics
                      compact
                      lang={lang}
                      statistics={contributedGradeStatistics?.statistics}
                      error={contributedGradeStatisticsError}
                      teacherByCourse={teacherByCourse}
                      copy={{
                        title: dict.course.details.past_grade_statistics,
                        semester: dict.course.details.semester,
                        instructor: dict.course.details.instructor,
                        enrollment: dict.course.details.enrollment,
                        average: dict.course.details.average,
                        standardDeviation:
                          dict.course.details.standard_deviation,
                        gpaScale: dict.course.details.past_grade_statistics_gpa,
                        percentScale:
                          dict.course.details.past_grade_statistics_percent,
                        contributed:
                          dict.course.details.past_grade_statistics_contributed,
                      }}
                    />
                  </CourseDetailSection>
                </section>
              )}

              <section id="other" className={cn(sectionClass, "order-8")}>
                <CourseDetailSection id="same-code-courses">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="font-bold">{details.related_courses}</h3>
                    <Button size="sm" variant="ghost" asChild>
                      <CourseDialogLink
                        to={`/${lang}/courses?nthu_courses%5BrefinementList%5D%5Bdepartment%5D%5B0%5D=${course.department}&nthu_courses%5Bquery%5D=${course.name_zh} ${course.teacher_zh.join(" ")}`}
                      >
                        {dict.course.details.view_more}{" "}
                        <ChevronRight className="ml-1 size-4" />
                      </CourseDialogLink>
                    </Button>
                  </div>
                  {relatedError ? (
                    <ErrorState
                      title={dict.common.load_error}
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void refetchRelated()}
                        >
                          {dict.common.try_again}
                        </Button>
                      }
                    />
                  ) : (
                    <div className="divide-y divide-border">
                      {relatedBySemester.map(([semester, offerings]) =>
                        offerings.map((offering, index) => {
                          const clash = getClashingCourse(offering);
                          const full =
                            offering.capacity != null &&
                            offering.capacity > 0 &&
                            offering.enrolled >= offering.capacity;
                          return (
                            <div
                              key={offering.raw_id}
                              className="relative grid grid-cols-[3rem_minmax(0,1fr)_auto_auto] items-start py-2 text-sm hover:bg-muted @4xl:grid-cols-[3rem_7rem_minmax(0,1fr)_12rem_5rem_1.5rem]"
                            >
                              <div className="col-start-1 row-start-1 pr-2 font-medium">
                                {index === 0 && toPrettySemester(semester)}
                              </div>
                              <div className="col-start-2 row-start-1 break-words pr-2">
                                {offering.teacher_zh?.map(
                                  (teacher, teacherIndex) => (
                                    <Fragment
                                      key={`${teacher}-${teacherIndex}`}
                                    >
                                      {teacherIndex > 0 ? ", " : ""}
                                      <span className="pointer-events-none relative z-10 [&_a]:pointer-events-auto">
                                        <InstructorLink
                                          lang={lang}
                                          name={teacher}
                                        >
                                          {localizeData(teacher)}
                                        </InstructorLink>
                                      </span>
                                    </Fragment>
                                  ),
                                )}
                              </div>
                              <div
                                className={cn(
                                  "col-span-3 col-start-2 row-start-2 break-words pr-2 @4xl:col-span-1 @4xl:col-start-3 @4xl:row-start-1",
                                  clash
                                    ? "text-destructive"
                                    : "text-muted-foreground",
                                )}
                              >
                                {getTimeVenuePairs(offering).map(
                                  ({ time, venue }, pairIndex) => (
                                    <div key={pairIndex}>
                                      {[venue && localizeData(venue), time]
                                        .filter(Boolean)
                                        .join(" ")}
                                    </div>
                                  ),
                                )}
                              </div>
                              <div className="col-span-3 col-start-2 row-start-3 flex flex-wrap gap-1 pr-2 @4xl:col-span-1 @4xl:col-start-4 @4xl:row-start-1">
                                {offering.course_scores && (
                                  <>
                                    <span>
                                      {offering.course_scores.type === "percent"
                                        ? details.percent_score
                                        : "GPA"}{" "}
                                      <b>{offering.course_scores.average}</b>
                                    </span>
                                    <span className="text-muted-foreground">
                                      {details.standard_deviation}{" "}
                                      {offering.course_scores.std_dev}
                                    </span>
                                  </>
                                )}
                              </div>
                              <div
                                className={cn(
                                  "col-start-3 row-start-1 pr-2 text-right @4xl:col-start-5",
                                  full && "text-destructive",
                                )}
                              >
                                {offering.capacity != null &&
                                offering.capacity > 0
                                  ? `${offering.enrolled}/${offering.capacity}`
                                  : `${offering.enrolled} ${tags.enrolled_suffix}`}
                              </div>
                              <button
                                type="button"
                                aria-label={`${dict.a11y.view_course_details} ${offering.raw_id}`}
                                onClick={() => openCourse(offering.raw_id)}
                                className="col-start-4 row-start-1 after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary @4xl:col-start-6"
                              >
                                <ChevronRight
                                  aria-hidden="true"
                                  className="size-4"
                                />
                              </button>
                            </div>
                          );
                        }),
                      )}
                    </div>
                  )}
                </CourseDetailSection>
              </section>
              {courseChanges && (
                <div className={cn(sectionClass, "order-9")}>
                  {courseChanges}
                </div>
              )}
            </div>
          </div>

          <aside className="order-2 flex min-w-0 flex-col gap-3 pb-3 @4xl:col-start-2 @4xl:row-start-1 @4xl:w-[340px] @4xl:shrink-0 @4xl:pb-0">
            <CourseDetailSection id="actions">
              <div
                className={cn(
                  "fixed left-0 z-50 flex h-16 w-full gap-2 bg-background px-4 pt-2 @4xl:static @4xl:h-auto @4xl:p-0",
                  bottomAware ? "bottom-20" : "bottom-0",
                )}
              >
                <Suspense fallback={null}>
                  <SelectCourseButtonDynamic
                    fullWidth
                    courseId={course.raw_id}
                    betweenActions={
                      <ShareCourseButton
                        iconOnly
                        link={`https://nthumods.com/courses/${course.raw_id}`}
                        displayName={`${course.name_zh} ${course.teacher_zh.join(",")}`}
                      />
                    }
                  />
                </Suspense>
              </div>
            </CourseDetailSection>

            {course.semester === timetableSemester &&
              !isCourseSelected(course.raw_id) && (
                <details className="group">
                  <summary
                    className={cn(
                      "flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden",
                      conflict
                        ? "bg-destructive/10 text-destructive"
                        : "bg-primary/10 text-primary",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      {conflict ? (
                        <span
                          className="size-2 shrink-0 rounded-full bg-destructive"
                          style={{ backgroundColor: colorMap[conflict.raw_id] }}
                          aria-hidden="true"
                        />
                      ) : (
                        <Check aria-hidden="true" className="size-4 shrink-0" />
                      )}
                      {conflict
                        ? details.timetable_clash.replace(
                            "{name}",
                            localizeData(conflict.name_zh),
                          )
                        : details.timetable_fit}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {details.show_timetable}
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 group-open:rotate-180"
                      />
                    </span>
                  </summary>
                  <MiniTimetable semester={course.semester} />
                </details>
              )}

            <div className="divide-y divide-border">
              <DetailRow wideLabel label={details.time_venue}>
                <div className="flex flex-col gap-1">
                  {getTimeVenuePairs(course).map(({ time, venue }, index) => (
                    <div key={index} className="flex flex-wrap gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 font-medium",
                          !time
                            ? "text-muted-foreground"
                            : getClashingCourse({ ...course, times: [time] }) &&
                                "text-destructive",
                        )}
                      >
                        <Clock
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                        {time || details.no_time}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5",
                          !venue && "text-muted-foreground",
                        )}
                      >
                        <MapPin
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                        {venue ? localizeData(venue) : details.no_venue}
                      </span>
                    </div>
                  ))}
                </div>
              </DetailRow>
              <DetailRow wideLabel label={dict.course.credits}>
                {course.credits}
              </DetailRow>
              <DetailRow wideLabel label={details.seats}>
                {remaining !== null && (
                  <>
                    <span
                      className={cn(
                        "font-medium",
                        remaining <= 5 && "text-destructive",
                      )}
                    >
                      {remaining <= 0
                        ? details.seats_full
                        : details.seats_remaining.replace(
                            "{count}",
                            String(remaining),
                          )}
                    </span>
                    {"・"}
                  </>
                )}
                {details.seats_enrolled.replace(
                  "{count}",
                  remaining === null
                    ? String(course.enrolled)
                    : `${course.enrolled}/${course.capacity}`,
                )}
                {course.reserve != null && course.reserve > 0 && (
                  <span className="ml-2 text-muted-foreground">
                    {tags.reserve_prefix} {course.reserve}
                  </span>
                )}
              </DetailRow>
              <CourseDetailSection
                id="enrollment-history"
                className="empty:hidden"
              >
                <EnrollmentHistoryChart
                  rawId={course.raw_id}
                  updatedAt={course.updated_at}
                  compact
                />
              </CourseDetailSection>
              {moduleVariant && (
                <CourseOverrideChance
                  moduleKey={moduleKey}
                  titleKeys={moduleVariant.titleKeys}
                  semester={course.semester}
                  noExtraSelection={noExtraSelection}
                  asFact
                />
              )}
              <DetailRow wideLabel label={details.teaching_language}>
                <span
                  className={cn(
                    tagClass,
                    english ? "bg-primary/10 text-primary" : "bg-muted",
                  )}
                >
                  {english ? tags.english : tags.chinese}
                </span>
              </DetailRow>
              {generalEducation.length > 0 && (
                <DetailRow wideLabel label={details.general_education}>
                  <Badge variant="outline" className="font-normal">
                    {generalEducation.join("・")}
                  </Badge>
                </DetailRow>
              )}
              {courseTags.length > 0 && (
                <DetailRow wideLabel label={details.tags_label}>
                  <div className="flex flex-wrap gap-1">
                    {courseTags.map(({ text, alert }, index) => (
                      <span
                        key={index}
                        className={cn(
                          tagClass,
                          alert
                            ? "bg-destructive/10 text-destructive"
                            : "bg-muted",
                        )}
                      >
                        {text}
                      </span>
                    ))}
                  </div>
                </DetailRow>
              )}
              <CourseDetailSection
                id="offering-history"
                className="empty:hidden"
              >
                {moduleVariant && (
                  <DetailRow
                    wideLabel
                    label={dict.course.module.offering_history}
                  >
                    <div className="flex flex-col gap-1">
                      <ModuleTermAvailability
                        semesters={moduleVariant.semesters}
                        size="sm"
                      />
                      <CourseDialogLink
                        to={`/${lang}/courses/module/${encodeURIComponent(moduleKey)}?title=${encodeURIComponent(course.name_zh)}`}
                        className="w-fit text-xs text-muted-foreground underline-offset-4 hover:underline"
                      >
                        {dict.course.module.view_all_semesters}
                      </CourseDialogLink>
                    </div>
                  </DetailRow>
                )}
              </CourseDetailSection>
            </div>
          </aside>

          {hasMembership && (
            <section className="order-4 border-t border-border py-4 @4xl:col-start-2 @4xl:row-start-2 @4xl:py-0">
              <h3 className="mb-2 font-bold @4xl:hidden">
                {details.counts_toward}
              </h3>
              <div className="divide-y divide-border">
                <CourseMembershipSection
                  id="compulsory-membership"
                  title={dict.course.details.compulsory}
                  values={course.compulsory_for ?? []}
                  filterKey="compulsory_for"
                  lang={lang}
                  formatValue={(value) =>
                    getFormattedClassCode(value, course.semester, lang)
                  }
                />
                <CourseMembershipSection
                  id="elective-membership"
                  title={dict.course.details.elective}
                  values={course.elective_for ?? []}
                  filterKey="elective_for"
                  lang={lang}
                  formatValue={(value) =>
                    getFormattedClassCode(value, course.semester, lang)
                  }
                />
                <CourseMembershipSection
                  id="first-specialization-membership"
                  title={dict.course.details.first_specialization}
                  values={course.first_specialization ?? []}
                  filterKey="first_specialization"
                  lang={lang}
                />
                <CourseMembershipSection
                  id="second-specialization-membership"
                  title={dict.course.details.second_specialization}
                  values={course.second_specialization ?? []}
                  filterKey="second_specialization"
                  lang={lang}
                />
                <CourseMembershipSection
                  id="cross-discipline-membership"
                  title={dict.course.details.cross_discipline}
                  values={course.cross_discipline ?? []}
                  filterKey="cross_discipline"
                  lang={lang}
                />
              </div>
            </section>
          )}

          <CourseDetailSection id="updated-at">
            <div className="order-10 flex flex-col gap-1 pt-3 text-xs text-muted-foreground @4xl:col-start-2 @4xl:row-start-3 @4xl:pt-0">
              <p>
                {details.details_updated} {formatUpdatedAt(course.updated_at)}
              </p>
              <p>
                {details.syllabus_updated}{" "}
                {formatUpdatedAt(course.course_syllabus?.updated_at)}
              </p>
            </div>
          </CourseDetailSection>

          <CourseDetailSection id="toc">
            <nav className="hidden border-t border-border text-sm @4xl:col-start-2 @4xl:row-start-4 @4xl:block">
              <ul className="sticky top-4 list-none">
                {hasEnrolmentNotes && (
                  <TOCNavItem
                    onNavigate={handleTocNavigate}
                    href="#before-enrol"
                    label={details.before_enrol}
                  />
                )}
                {course.prerequisites && (
                  <TOCNavItem
                    onNavigate={handleTocNavigate}
                    href="#prerequesites"
                    label={details.prerequesites}
                  />
                )}
                {!missingSyllabus && (
                  <TOCNavItem
                    onNavigate={handleTocNavigate}
                    href="#syllabus"
                    label={details.syllabus_title}
                  />
                )}
                {moduleKey && (
                  <TOCNavItem
                    onNavigate={handleTocNavigate}
                    href="#native-reviews"
                    label={details.native_reviews.title}
                  />
                )}
                {hasGrades && (
                  <TOCNavItem
                    onNavigate={handleTocNavigate}
                    href="#grades"
                    label={details.grades_title}
                  />
                )}
                <TOCNavItem
                  onNavigate={handleTocNavigate}
                  href="#other"
                  label={details.related_courses}
                />
                {hasCourseChanges && (
                  <TOCNavItem
                    onNavigate={handleTocNavigate}
                    href="#changes"
                    label={details.changes.title}
                  />
                )}
              </ul>
            </nav>
          </CourseDetailSection>
        </div>
      </div>
    </Fade>
  );
};

export default CourseDetailContainer;
