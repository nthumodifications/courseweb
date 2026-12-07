import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { toPrettySemester } from "@/helpers/semester";
import { contentLanguage } from "@/helpers/contentLanguage";
import { useLocalizedZhData } from "@/hooks/useLocalizedZh";
import {
  getModuleBrief,
  getModuleScores,
  type ModuleVariant,
} from "@/lib/modules";
import {
  getCapacityHistory,
  getCommonTimes,
  getDemandSeries,
  getInstructorInsights,
  getLanguages,
  getRecentFill,
  summariseScores,
  type ModuleScore,
  type ScoreSummary,
} from "@/lib/module-insights";
import {
  encodeInstructorRouteParam,
  isInstructorPageName,
} from "@/lib/instructors";
import { CourseDialogLink } from "./CourseDialog";
import { CourseDetailRow } from "./CoursePageFrame";
import { ModuleDemandChart } from "./ModuleDemandChart";
import { ModuleTermAvailability } from "./ModuleTermAvailability";
import ClampedSyllabusDescription from "@/components/CourseDetails/ClampedSyllabusDescription";

const STALE_TIME = 24 * 60 * 60 * 1000;

// Grades are a bonus: the page reads the same without them.
export const useModuleScores = (variant: ModuleVariant | undefined) => {
  const rawIds = useMemo(
    () => variant?.offerings.map((offering) => offering.raw_id) ?? [],
    [variant],
  );
  const { data = [] } = useQuery({
    queryKey: ["module-scores", rawIds],
    queryFn: () => getModuleScores(rawIds),
    enabled: rawIds.length > 0,
    staleTime: STALE_TIME,
    retry: false,
  });
  return data;
};

export const useModuleBrief = (variant: ModuleVariant | undefined) => {
  const latest = variant?.offerings.at(-1);
  const { data: brief } = useQuery({
    queryKey: ["module-brief", latest?.raw_id],
    queryFn: () => getModuleBrief(latest!.raw_id),
    enabled: Boolean(latest),
    staleTime: STALE_TIME,
    retry: false,
  });
  return { brief, latest };
};

const useScoreLabel = () => {
  const dict = useDictionary();
  return (score: ScoreSummary) =>
    `${score.average.toFixed(score.type === "gpa" ? 2 : 1)} ${
      score.type === "gpa"
        ? dict.course.module.stats.gpa_scale
        : dict.course.module.stats.percent_scale
    }`;
};

export type ModuleStatProps = {
  value: string;
  label: string;
  hint?: string;
  compact?: boolean;
};

export const ModuleStat = ({
  value,
  label,
  hint,
  compact = false,
}: ModuleStatProps) => (
  <div className="flex min-w-0 flex-col">
    <dd
      className={`break-all font-bold ${compact ? "text-lg leading-6" : value.length > 8 ? "text-lg leading-8" : "text-xl"}`}
    >
      {value}
    </dd>
    <dt className="text-sm text-muted-foreground">{label}</dt>
    {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
  </div>
);

/** Plain-text facts column mirroring CourseDetailsContainer's right sidebar. */
export const ModuleStats = ({
  variant,
  scores: providedScores,
}: {
  variant: ModuleVariant;
  scores?: ModuleScore[];
}) => {
  const dict = useDictionary();
  const labels = dict.course.module.stats;
  const queriedScores = useModuleScores(providedScores ? undefined : variant);
  const scores = providedScores ?? queriedScores;

  const recentFill = getRecentFill(getDemandSeries(variant.offerings));
  const score = summariseScores(scores)[0];
  const time = getCommonTimes(variant.offerings)[0];
  const languages = getLanguages(variant.offerings)
    .slice(0, 2)
    .map((entry) => entry.value)
    .join(" / ");

  return (
    <div className="divide-y divide-border">
      <CourseDetailRow label={dict.course.credits}>
        {variant.credits.join(" / ")}
      </CourseDetailRow>
      <CourseDetailRow label={dict.course.module.offering_history}>
        <div className="flex flex-col gap-1">
          <span>
            {variant.semesters.length} {dict.course.module.semesters_count}
          </span>
          <ModuleTermAvailability semesters={variant.semesters} size="sm" />
        </div>
      </CourseDetailRow>
      {recentFill !== null && (
        <CourseDetailRow label={labels.recent_fill}>
          <span
            className={cn(
              "font-medium tabular-nums",
              recentFill >= 1 && "text-destructive",
            )}
          >
            {Math.round(recentFill * 100)}%
          </span>
          <span className="block text-xs text-muted-foreground">
            {labels.recent_fill_hint}
          </span>
        </CourseDetailRow>
      )}
      {score && (
        <CourseDetailRow label={labels.average_score}>
          <span className="font-medium tabular-nums">
            {score.average.toFixed(score.type === "gpa" ? 2 : 1)}
          </span>
          <span className="block text-xs text-muted-foreground">
            {score.type === "gpa" ? labels.gpa_scale : labels.percent_scale}・
            {score.count} {labels.classes}
          </span>
        </CourseDetailRow>
      )}
      {time && (
        <CourseDetailRow label={labels.usual_time}>
          {time.value}
        </CourseDetailRow>
      )}
      {languages && (
        <CourseDetailRow label={labels.language}>{languages}</CourseDetailRow>
      )}
    </div>
  );
};

/** Who has taught it, how often, and their published class averages. */
export const ModuleInstructors = ({
  variant,
  lang,
  selected,
  onSelect,
  scores: providedScores,
}: {
  variant: ModuleVariant;
  lang: string;
  selected: string | null;
  onSelect: (key: string | null) => void;
  scores?: ModuleScore[];
}) => {
  const dict = useDictionary();
  const localizeData = useLocalizedZhData();
  const [expanded, setExpanded] = useState(false);
  const queriedScores = useModuleScores(providedScores ? undefined : variant);
  const scores = providedScores ?? queriedScores;
  const scoreLabel = useScoreLabel();
  const instructors = getInstructorInsights(variant.offerings, scores);
  const visible = expanded ? instructors : instructors.slice(0, 6);
  const contentLang = contentLanguage(lang);

  if (instructors.length === 0) return null;

  return (
    <section className="flex flex-col gap-2 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold">{dict.course.module.instructors}</h3>
        {selected && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {dict.course.module.clear_instructor_filter}
          </button>
        )}
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {visible.map((instructor) => {
          const active = selected === instructor.key;
          const score = instructor.scores[0];
          const displayName =
            contentLang === "en"
              ? instructor.nameEn || instructor.nameZh
              : localizeData(instructor.nameZh);
          const hasProfilePage = isInstructorPageName(instructor.nameZh);
          return (
            <li key={instructor.key} className="flex items-center gap-1">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(active ? null : instructor.key)}
                className="flex min-w-0 flex-1 flex-row items-baseline gap-2 py-2 text-left text-sm hover:text-foreground"
              >
                <span
                  className={cn(
                    "shrink-0",
                    active ? "font-bold text-primary" : "font-medium",
                  )}
                >
                  {displayName}
                </span>
                <span className="truncate text-xs text-muted-foreground tabular-nums">
                  {instructor.semesters.length}{" "}
                  {dict.course.module.semesters_count}・
                  {toPrettySemester(instructor.latestSemester)}
                </span>
                {score && (
                  <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                    {dict.course.module.average_short} {scoreLabel(score)}
                  </span>
                )}
              </button>
              {hasProfilePage && (
                <CourseDialogLink
                  to={`/${contentLang}/courses/instructor/${encodeInstructorRouteParam(instructor.nameZh)}`}
                  aria-label={`${displayName} - ${dict.course.instructor.title}`}
                  className="flex shrink-0 items-center p-1 text-muted-foreground hover:text-foreground"
                >
                  <ChevronRight className="size-4" aria-hidden="true" />
                </CourseDialogLink>
              )}
            </li>
          );
        })}
      </ul>
      {instructors.length > 6 && (
        <button
          type="button"
          className="w-fit text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
        >
          {expanded
            ? dict.course.module.show_fewer
            : `+${instructors.length - 6}`}
        </button>
      )}
    </section>
  );
};

/** The description from the most recent syllabus that has one. */
export const ModuleBrief = ({ variant }: { variant: ModuleVariant }) => {
  const dict = useDictionary();
  const { brief, latest } = useModuleBrief(variant);

  if (!brief || !latest) return null;

  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-bold">{dict.course.module.brief}</h3>
      <ClampedSyllabusDescription key={latest.raw_id}>
        {brief.trim()}
      </ClampedSyllabusDescription>
      <p className="text-xs text-muted-foreground">
        {dict.course.module.brief_from.replace(
          "{semester}",
          toPrettySemester(latest.semester),
        )}
      </p>
    </div>
  );
};

/** Seats filled per semester. Needs at least two semesters to be a trend. */
export const ModuleDemand = ({ variant }: { variant: ModuleVariant }) => {
  const dict = useDictionary();
  const series = getDemandSeries(variant.offerings);
  if (series.length < 2) return null;

  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-bold">{dict.course.module.demand.title}</h3>
      <p className="text-sm text-muted-foreground">
        {dict.course.module.demand.caption}
      </p>
      <ModuleDemandChart series={series} />
    </div>
  );
};

/** Total seats offered per semester, most recent last. */
export const ModuleSeatHistory = ({ variant }: { variant: ModuleVariant }) => {
  const dict = useDictionary();
  const points = getCapacityHistory(variant.offerings);
  if (points.length < 2) return null;

  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-bold">{dict.course.module.seat_history}</h3>
      <ol className="flex flex-row flex-wrap gap-4 text-sm">
        {points.map((point) => (
          <li key={point.semester} className="flex flex-col">
            <span className="text-xs text-muted-foreground tabular-nums">
              {toPrettySemester(point.semester)}
            </span>
            <span className="font-medium tabular-nums">{point.capacity}</span>
            {point.sections > 1 && (
              <span className="text-xs text-muted-foreground">
                {point.sections} {dict.course.module.stats.classes}
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
};
