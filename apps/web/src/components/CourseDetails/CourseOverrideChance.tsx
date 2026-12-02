import { useQuery } from "@tanstack/react-query";
import { ModuleStat } from "@/components/Courses/ModuleInsights";
import useDictionary from "@/dictionaries/useDictionary";
import { estimateOverride } from "@/lib/module-insights";
import { getModuleSeatHistory, normalizeCourseTitle } from "@/lib/modules";

/** Override chance inferred from past semesters. */
export const CourseOverrideChance = ({
  moduleKey,
  titleKeys,
  semester,
  noExtraSelection,
  asFact = false,
}: {
  moduleKey: string;
  /** Titles this course has used; codes get reused for unrelated courses. */
  titleKeys: readonly string[];
  semester: string;
  noExtraSelection: boolean;
  asFact?: boolean;
}) => {
  const dict = useDictionary();
  const labels = dict.course.details.override;
  const { data } = useQuery({
    queryKey: ["module-seat-history", moduleKey],
    queryFn: () => getModuleSeatHistory(moduleKey),
    enabled: Boolean(moduleKey),
    staleTime: 24 * 60 * 60 * 1000,
    retry: false,
  });

  const rows = (data ?? []).filter((row) =>
    titleKeys.includes(normalizeCourseTitle(row.name_zh)),
  );
  const estimate = estimateOverride(rows, semester, noExtraSelection);
  if (!estimate) return null;

  const value =
    estimate.probability === null
      ? labels.closed_value
      : `${Math.round(estimate.probability * 100)}%`;
  const basis =
    estimate.probability === null
      ? undefined
      : labels.basis
          .replace("{over}", String(estimate.overSemesters))
          .replace("{total}", String(estimate.semesters));

  // In the facts column the chance reads like the other rows: plain small text.
  if (asFact)
    return (
      <dl className="flex gap-3 py-2">
        <dt className="w-[72px] shrink-0 text-xs text-muted-foreground">
          {labels.title}
        </dt>
        <dd className="text-sm">
          {value}
          {basis && (
            <span className="block text-xs text-muted-foreground">{basis}</span>
          )}
        </dd>
      </dl>
    );

  return (
    <dl>
      <ModuleStat value={value} label={labels.title} hint={basis} />
    </dl>
  );
};
