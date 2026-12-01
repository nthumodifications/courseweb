import { useQuery } from "@tanstack/react-query";
import { ModuleStat } from "@/components/Courses/ModuleInsights";
import useDictionary from "@/dictionaries/useDictionary";
import { toPrettySemester } from "@/helpers/semester";
import { estimateOverride, getCapacityHistory } from "@/lib/module-insights";
import { getModuleSeatHistory, normalizeCourseTitle } from "@/lib/modules";

/** Override chance inferred from past semesters, with past seat counts. */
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
  const capacities = getCapacityHistory(rows, semester);
  if (!estimate && capacities.length < 2) return null;

  return (
    <div className="flex flex-col gap-3">
      {estimate && (
        <div className="flex flex-col gap-1">
          <dl>
            <ModuleStat
              value={
                estimate.probability === null
                  ? labels.closed_value
                  : `${Math.round(estimate.probability * 100)}%`
              }
              label={labels.title}
              hint={
                estimate.semesters > 0
                  ? labels.basis
                      .replace("{over}", String(estimate.overSemesters))
                      .replace("{total}", String(estimate.semesters))
                  : undefined
              }
            />
          </dl>
          <p className="text-sm">{labels[estimate.likelihood]}</p>
        </div>
      )}
      {capacities.length > 1 && (
        <div className="flex flex-col gap-1">
          <h3 className="font-bold text-base">{labels.capacity_history}</h3>
          <ol className="flex flex-row flex-wrap gap-3 text-sm">
            {capacities.map((point, index) => {
              // Totals only compare when the number of sections is the same.
              const change =
                point.semester === semester &&
                capacities[index - 1]?.sections === point.sections
                  ? point.capacity - capacities[index - 1].capacity
                  : 0;
              return (
                <li key={point.semester} className="flex flex-col">
                  <span className="text-xs text-muted-foreground">
                    {toPrettySemester(point.semester)}
                  </span>
                  <span className="font-medium tabular-nums">
                    {point.capacity}
                    {change !== 0 && (
                      <span className="font-normal text-muted-foreground">
                        {` ${change > 0 ? "▲" : "▼"}${Math.abs(change)}`}
                      </span>
                    )}
                  </span>
                  {point.sections > 1 && (
                    <span className="text-xs text-muted-foreground">
                      {point.sections} {dict.course.module.stats.classes}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
};
