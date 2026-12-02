import { expect, test } from "bun:test";
import { getCourseStaleDays } from "./course-staleness";

const now = new Date("2026-10-01T12:00:00Z");

test("reports whole days for stale data in the active semester", () => {
  expect(getCourseStaleDays("2026-09-25T00:00:00Z", "11510", now)).toBe(6);
});

test("suppresses recent data up to and including three days old", () => {
  expect(getCourseStaleDays("2026-09-29T00:00:00Z", "11510", now)).toBeNull();
  expect(getCourseStaleDays("2026-09-28T12:00:00Z", "11510", now)).toBeNull();
});

test("suppresses stale data for a past semester", () => {
  expect(getCourseStaleDays("2026-09-25T00:00:00Z", "11420", now)).toBeNull();
});

test("suppresses invalid timestamps", () => {
  expect(getCourseStaleDays("invalid", "11510", now)).toBeNull();
});
