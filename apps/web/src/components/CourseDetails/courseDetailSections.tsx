import type { ReactNode } from "react";

export const COURSE_DETAIL_SECTION_REGISTRY = [
  { id: "header" },
  { id: "restrictions" },
  { id: "remarks" },
  { id: "prerequisites" },
  { id: "syllabus-summary" },
  { id: "syllabus-brief" },
  { id: "syllabus-description" },
  { id: "native-reviews" },
  { id: "current-scores" },
  { id: "overall-grade-summary" },
  { id: "historical-grade-statistics" },
  { id: "same-code-courses" },
  { id: "actions" },
  { id: "enrollment-history" },
  { id: "offering-history" },
  { id: "compulsory-membership" },
  { id: "elective-membership" },
  { id: "first-specialization-membership" },
  { id: "second-specialization-membership" },
  { id: "cross-discipline-membership" },
  { id: "updated-at" },
  { id: "toc" },
] as const;

export type CourseDetailSectionId =
  (typeof COURSE_DETAIL_SECTION_REGISTRY)[number]["id"];

export const COURSE_DETAIL_SECTION_IDS = COURSE_DETAIL_SECTION_REGISTRY.map(
  ({ id }) => id,
) as CourseDetailSectionId[];

// Kept as an exported compatibility surface; there are currently no dialog-only exclusions.
export const COURSE_DETAIL_DIALOG_EXCLUDED_SECTION_IDS: readonly CourseDetailSectionId[] =
  [];

export const getCourseDetailDialogSectionIds = () => [
  ...COURSE_DETAIL_SECTION_IDS,
];

export const isRegisteredCourseDetailSection = (
  id: string,
): id is CourseDetailSectionId =>
  COURSE_DETAIL_SECTION_REGISTRY.some((section) => section.id === id);

/** The page and dialog share these marker wrappers and therefore this registry. */
export const CourseDetailSection = ({
  id,
  children,
  className = "contents",
}: {
  id: CourseDetailSectionId;
  children: ReactNode;
  className?: string;
}) => (
  <div data-course-detail-section={id} className={className}>
    {children}
  </div>
);
