import { describe, expect, test } from "bun:test";
import {
  isChristmasSeason,
  shouldShowChristmasSnowfall,
} from "./christmasSeason";

const day = (month: number, date: number, hour = 12) =>
  new Date(2026, month - 1, date, hour);

describe("isChristmasSeason", () => {
  test("covers 22 to 27 December, both days included", () => {
    expect(isChristmasSeason(day(12, 22, 0))).toBe(true);
    expect(isChristmasSeason(day(12, 25))).toBe(true);
    expect(isChristmasSeason(day(12, 27, 23))).toBe(true);
  });

  test("is off the day before and the day after", () => {
    expect(isChristmasSeason(day(12, 21, 23))).toBe(false);
    expect(isChristmasSeason(day(12, 28, 0))).toBe(false);
  });

  test("is off on the same days in other months", () => {
    expect(isChristmasSeason(day(11, 25))).toBe(false);
    expect(isChristmasSeason(day(1, 25))).toBe(false);
  });
});

describe("shouldShowChristmasSnowfall", () => {
  const base = {
    date: day(12, 24),
    prefersReducedMotion: false,
    zenMode: false,
    transitionSpeed: "default" as const,
  };

  test("shows in season with motion allowed", () => {
    expect(shouldShowChristmasSnowfall(base)).toBe(true);
  });

  test("stays hidden out of season", () => {
    expect(shouldShowChristmasSnowfall({ ...base, date: day(12, 28) })).toBe(
      false,
    );
  });

  test("respects the system reduced-motion preference", () => {
    expect(
      shouldShowChristmasSnowfall({ ...base, prefersReducedMotion: true }),
    ).toBe(false);
  });

  test("stays out of zen mode", () => {
    expect(shouldShowChristmasSnowfall({ ...base, zenMode: true })).toBe(false);
  });

  test("stays hidden when the user turned animations to instant", () => {
    expect(
      shouldShowChristmasSnowfall({ ...base, transitionSpeed: "instant" }),
    ).toBe(false);
  });
});
