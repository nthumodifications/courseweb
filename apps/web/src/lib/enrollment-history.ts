// Pure: no Supabase import, so tests can use it without an environment.

const DAY = 86_400_000;
const TAIPEI_OFFSET = 8 * 60 * 60 * 1000;

export interface EnrollmentRow {
  recorded_on: string;
  enrolled: number;
  capacity: number | null;
}

export interface EnrollmentPoint {
  /** Midnight UTC of the recorded day, so spacing on the axis is true to time. */
  time: number;
  enrolled: number;
  capacity: number | null;
}

/**
 * Rows exist only for days the numbers changed, so the last one is carried
 * forward to `until` (the last sync). Empty unless enrollment itself moved.
 */
export const getEnrollmentSeries = (
  rows: readonly EnrollmentRow[],
  until: string | null,
): EnrollmentPoint[] => {
  const points = rows
    .map((row) => ({
      time: Date.parse(row.recorded_on),
      enrolled: row.enrolled,
      capacity: row.capacity,
    }))
    .filter((point) => Number.isFinite(point.time))
    .sort((left, right) => left.time - right.time);
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return [];
  if (points.every((point) => point.enrolled === first.enrolled)) return [];

  // recorded_on is a Taipei (UTC+8, no DST) day, so the last sync must be too.
  const end = Math.floor((Date.parse(until ?? "") + TAIPEI_OFFSET) / DAY) * DAY;
  return end > last.time ? [...points, { ...last, time: end }] : points;
};

const RECENT_CHANGE_DAYS = 60;

/** True when enrollment last changed within the past two months, so the chart is still news. */
export const hasRecentEnrollmentChange = (
  rows: readonly EnrollmentRow[],
  now: Date,
) => {
  const latest = Math.max(
    ...rows.map((row) => Date.parse(row.recorded_on)).filter(Number.isFinite),
  );
  return (
    Number.isFinite(latest) &&
    now.getTime() - latest <= RECENT_CHANGE_DAYS * DAY
  );
};
