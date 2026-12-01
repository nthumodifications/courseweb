// Pure summaries of a module's offerings. No Supabase import, so tests and
// any component can use it without an environment.

export interface InsightOffering {
  raw_id: string;
  semester: string;
  teacher_zh: string[] | null;
  teacher_en: string[] | null;
  times: string[] | null;
  language: string | null;
  capacity: number | null;
  enrolled: number | null;
}

export type DemandOffering = Pick<
  InsightOffering,
  "semester" | "capacity" | "enrolled"
>;

export interface ModuleScore {
  raw_id: string;
  average: number;
  std_dev: number;
  type: string;
  enrollment: number | null;
}

export interface DemandPoint {
  semester: string;
  enrolled: number;
  capacity: number;
  /** Enrolled as a share of capacity; 1 means exactly full. */
  fill: number;
  sections: number;
}

/** Seats filled per semester, over sections that publish both numbers. */
export const getDemandSeries = (
  offerings: readonly DemandOffering[],
): DemandPoint[] => {
  const bySemester = new Map<string, DemandPoint>();
  for (const offering of offerings) {
    // Older semesters store 0 enrolled because the number was never recorded.
    if (!offering.capacity || !offering.enrolled) continue;
    const point = bySemester.get(offering.semester) ?? {
      semester: offering.semester,
      enrolled: 0,
      capacity: 0,
      fill: 0,
      sections: 0,
    };
    point.enrolled += offering.enrolled;
    point.capacity += offering.capacity;
    point.sections += 1;
    bySemester.set(offering.semester, point);
  }
  return [...bySemester.values()]
    .map((point) => ({ ...point, fill: point.enrolled / point.capacity }))
    .sort((left, right) => left.semester.localeCompare(right.semester));
};

/** Seat-weighted fill over the most recent semesters, or null without data. */
export const getRecentFill = (series: readonly DemandPoint[], recent = 4) => {
  const points = series.slice(-recent);
  const capacity = points.reduce((sum, point) => sum + point.capacity, 0);
  if (capacity === 0) return null;
  return points.reduce((sum, point) => sum + point.enrolled, 0) / capacity;
};

const mostCommon = (values: readonly string[]) => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()]
    .sort(
      (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
    )
    .map(([value, count]) => ({ value, count }));
};

/** Time-slot codes the course has used, most frequent first. */
export const getCommonTimes = (offerings: readonly InsightOffering[]) =>
  mostCommon(
    offerings.flatMap((offering) =>
      (offering.times ?? []).map((time) => time.trim()).filter(Boolean),
    ),
  );

export const getLanguages = (offerings: readonly InsightOffering[]) =>
  mostCommon(
    offerings
      .map((offering) => (offering.language ?? "").trim())
      .filter(Boolean),
  );

export interface ScoreSummary {
  type: string;
  average: number;
  count: number;
}

/**
 * Mean of the published class averages, per grading scale. Percent and GPA
 * averages are never mixed; the scale with more data comes first.
 */
export const summariseScores = (
  scores: readonly ModuleScore[],
): ScoreSummary[] => {
  const byType = new Map<string, number[]>();
  for (const score of scores) {
    if (!Number.isFinite(score.average)) continue;
    byType.set(score.type, [...(byType.get(score.type) ?? []), score.average]);
  }
  return [...byType.entries()]
    .map(([type, values]) => ({
      type,
      count: values.length,
      average: values.reduce((sum, value) => sum + value, 0) / values.length,
    }))
    .sort((left, right) => right.count - left.count);
};

export interface InstructorScoreHistory {
  raw_id: string;
  semester: string;
  scores: ModuleScore[];
}

export const getInstructorScoreHistory = (
  offerings: readonly InsightOffering[],
  scores: readonly ModuleScore[],
  instructorName: string,
): InstructorScoreHistory[] => {
  const scoresByOffering = new Map<string, ModuleScore[]>();
  for (const score of scores) {
    scoresByOffering.set(score.raw_id, [
      ...(scoresByOffering.get(score.raw_id) ?? []),
      score,
    ]);
  }

  return offerings.flatMap((offering) => {
    if (!offering.teacher_zh?.includes(instructorName)) return [];
    const offeringScores = scoresByOffering.get(offering.raw_id) ?? [];
    return offeringScores.length > 0
      ? [
          {
            raw_id: offering.raw_id,
            semester: offering.semester,
            scores: offeringScores,
          },
        ]
      : [];
  });
};

export interface InstructorInsight {
  key: string;
  nameZh: string;
  nameEn: string;
  semesters: string[];
  latestSemester: string;
  scores: ScoreSummary[];
}

/** Who has taught it: semesters taught and their published class averages. */
export const getInstructorInsights = (
  offerings: readonly InsightOffering[],
  scores: readonly ModuleScore[],
): InstructorInsight[] => {
  const scoresByOffering = new Map<string, ModuleScore[]>();
  for (const score of scores) {
    scoresByOffering.set(score.raw_id, [
      ...(scoresByOffering.get(score.raw_id) ?? []),
      score,
    ]);
  }

  const byInstructor = new Map<
    string,
    {
      nameZh: string;
      nameEn: string;
      semesters: Set<string>;
      scores: ModuleScore[];
    }
  >();
  for (const offering of offerings) {
    (offering.teacher_zh ?? []).forEach((nameZh, index) => {
      const key = nameZh.trim();
      if (!key) return;
      const entry = byInstructor.get(key) ?? {
        nameZh: key,
        nameEn: (offering.teacher_en?.[index] ?? "").trim(),
        semesters: new Set<string>(),
        scores: [],
      };
      entry.semesters.add(offering.semester);
      entry.scores.push(...(scoresByOffering.get(offering.raw_id) ?? []));
      byInstructor.set(key, entry);
    });
  }

  return [...byInstructor.entries()]
    .map(([key, entry]) => {
      const semesters = [...entry.semesters].sort((left, right) =>
        left.localeCompare(right),
      );
      return {
        key,
        nameZh: entry.nameZh,
        nameEn: entry.nameEn,
        semesters,
        latestSemester: semesters.at(-1)!,
        scores: summariseScores(entry.scores),
      };
    })
    .sort(
      (left, right) =>
        right.latestSemester.localeCompare(left.latestSemester) ||
        right.semesters.length - left.semesters.length ||
        left.key.localeCompare(right.key),
    );
};

export interface OverrideOffering {
  semester: string;
  capacity: number | null;
  enrolled: number | null;
}

export type OverrideLikelihood =
  | "closed" // this semester's notes say 加簽 is not accepted
  | "likely" // most past semesters ended over capacity
  | "possible" // half or fewer past semesters ended over capacity
  | "unlikely" // filled up before, but never went past capacity
  | "not_needed"; // never filled, so there was nothing to override

export interface OverrideEstimate {
  likelihood: OverrideLikelihood;
  /** Past semesters with usable numbers. */
  semesters: number;
  /** Of those, how many ended over capacity. */
  overSemesters: number;
  /**
   * Chance in 0..1 that this semester ends over capacity: the past share,
   * pulled toward the base rate so one semester never reads as certainty.
   * Null when the course notes rule overrides out.
   */
  probability: number | null;
}

const OVERRIDE_BASE_RATE = 0.25;

/**
 * Whether a 加簽 request has a realistic chance, inferred from how past
 * semesters of the same course ended. Enrolled above capacity is the signal:
 * it is a proxy, since individual approvals are not published. Returns null when
 * there is no past data to infer from.
 */
export const estimateOverride = (
  offerings: readonly OverrideOffering[],
  currentSemester: string,
  currentNoExtraSelection = false,
): OverrideEstimate | null => {
  const bySemester = new Map<
    string,
    { capacity: number; enrolled: number; over: boolean }
  >();
  for (const offering of offerings) {
    if (offering.semester >= currentSemester) continue;
    // Same rule as the demand chart: 0 enrolled means "never recorded".
    if (!offering.capacity || !offering.enrolled) continue;
    const entry = bySemester.get(offering.semester) ?? {
      capacity: 0,
      enrolled: 0,
      over: false,
    };
    entry.capacity += offering.capacity;
    entry.enrolled += offering.enrolled;
    entry.over ||= offering.enrolled > offering.capacity;
    bySemester.set(offering.semester, entry);
  }
  const semesters = bySemester.size;
  const overSemesters = [...bySemester.values()].filter(
    (entry) => entry.over,
  ).length;

  if (currentNoExtraSelection) {
    return {
      likelihood: "closed",
      semesters,
      overSemesters,
      probability: null,
    };
  }
  if (semesters === 0) return null;

  const filled = [...bySemester.values()].some(
    (entry) => entry.enrolled >= entry.capacity,
  );
  const probability = (overSemesters + OVERRIDE_BASE_RATE) / (semesters + 1);
  const likelihood: OverrideLikelihood =
    overSemesters === 0
      ? filled
        ? "unlikely"
        : "not_needed"
      : probability >= 0.5
        ? "likely"
        : "possible";
  return { likelihood, semesters, overSemesters, probability };
};

export interface CapacityPoint {
  semester: string;
  capacity: number;
  sections: number;
}

/**
 * Total seats per semester up to `currentSemester`, most recent `limit`.
 * A semester with any section of unknown capacity is left out, because its
 * total would look like a cut.
 */
export const getCapacityHistory = (
  offerings: readonly OverrideOffering[],
  currentSemester: string,
  limit = 6,
): CapacityPoint[] => {
  const bySemester = new Map<string, CapacityPoint>();
  const incomplete = new Set<string>();
  for (const { semester, capacity } of offerings) {
    if (semester > currentSemester) continue;
    if (!capacity) {
      incomplete.add(semester);
      continue;
    }
    const point = bySemester.get(semester) ?? {
      semester,
      capacity: 0,
      sections: 0,
    };
    point.capacity += capacity;
    point.sections += 1;
    bySemester.set(semester, point);
  }
  return [...bySemester.values()]
    .filter((point) => !incomplete.has(point.semester))
    .sort((left, right) => left.semester.localeCompare(right.semester))
    .slice(-limit);
};
