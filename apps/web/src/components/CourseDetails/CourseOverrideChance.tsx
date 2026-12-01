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
}: {
  moduleKey: string;
  /** Titles this course has used; codes get reused for unrelated courses. */
  titleKeys: readonly string[];
  semester: string;
  noExtraSelection: boolean;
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

  return (
    <dl>
      <ModuleStat
        value={
          estimate.probability === null
            ? labels.closed_value
            : `${Math.round(estimate.probability * 100)}%`
        }
        label={labels.title}
        hint={
          estimate.probability === null
            ? undefined
            : labels.basis
                .replace("{over}", String(estimate.overSemesters))
                .replace("{total}", String(estimate.semesters))
        }
      />
    </dl>
  );
};
