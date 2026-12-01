import { describe, expect, test } from "bun:test";
import { getEnrollmentSeries } from "./enrollment-history";

const row = (recorded_on: string, enrolled: number, capacity = 60) => ({
  recorded_on,
  enrolled,
  capacity,
});
const day = (value: string) => Date.parse(value);

describe("getEnrollmentSeries", () => {
  test("sorts by day and carries the last value to the last sync", () => {
    const series = getEnrollmentSeries(
      [row("2026-12-05", 60), row("2026-12-01", 0)],
      "2026-12-09T22:30:00Z",
    );
    expect(series.map((point) => [point.time, point.enrolled])).toEqual([
      [day("2026-12-01"), 0],
      [day("2026-12-05"), 60],
      [day("2026-12-10"), 60],
    ]);
  });

  test("adds nothing when the last sync is not later or unknown", () => {
    const rows = [row("2026-12-01", 0), row("2026-12-05", 60)];
    expect(getEnrollmentSeries(rows, "2026-12-05T01:00:00Z")).toHaveLength(2);
    expect(getEnrollmentSeries(rows, null)).toHaveLength(2);
  });

  test("is empty until enrollment moves", () => {
    expect(getEnrollmentSeries([], null)).toEqual([]);
    expect(
      getEnrollmentSeries(
        [row("2026-12-01", 5), row("2026-12-02", 5, 70)],
        "2026-12-09",
      ),
    ).toEqual([]);
  });
});
