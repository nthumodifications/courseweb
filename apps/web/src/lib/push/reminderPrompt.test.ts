import { expect, test } from "bun:test";
import { promptAfterAdd, snooze } from "./reminderPrompt";

test("only supported devices with reminders off are eligible", () => {
  expect(promptAfterAdd(true, false, null, 0).show).toBe(true);
  expect(promptAfterAdd(false, false, null, 0).show).toBe(false);
  expect(promptAfterAdd(true, true, null, 0).show).toBe(false);
});

test("dismissal persists regardless of time or add count", () => {
  expect(promptAfterAdd(true, false, "dismissed", Date.now(), 10).show).toBe(
    false,
  );
});

test("snooze expires on the third added course, including batches", () => {
  const first = promptAfterAdd(true, false, snooze(0), 1);
  expect(first.show).toBe(false);
  const second = promptAfterAdd(true, false, first.answer, 2);
  expect(second.show).toBe(false);
  expect(promptAfterAdd(true, false, second.answer, 3).show).toBe(true);
  expect(promptAfterAdd(true, false, first.answer, 2, 2).show).toBe(true);
});

test("the first add after seven days also ends a snooze", () => {
  const week = 7 * 24 * 60 * 60 * 1000;
  expect(promptAfterAdd(true, false, snooze(0), week - 1).show).toBe(false);
  expect(promptAfterAdd(true, false, snooze(0), week).show).toBe(true);
});
