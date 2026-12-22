const key = "class_reminder_prompt";
type Answer = "dismissed" | { until: number; remaining: number } | null;
let fallback: Answer | undefined;

export const snooze = (now: number): Answer => ({
  until: now + 7 * 86400000,
  remaining: 3,
});

export function promptAfterAdd(
  supported: boolean,
  enabled: boolean,
  answer: Answer,
  now: number,
  count = 1,
) {
  if (!supported || enabled || answer === "dismissed")
    return { show: false, answer };
  if (answer && now < answer.until && answer.remaining > count) {
    return {
      show: false,
      answer: { ...answer, remaining: answer.remaining - count },
    };
  }
  return { show: true, answer: null };
}

export function saveAnswer(answer: Answer) {
  try {
    localStorage.setItem(key, JSON.stringify(answer));
    fallback = undefined;
  } catch {
    fallback = answer;
    // Keep the choice for this page when storage is disabled.
  }
}

export function checkPrompt(
  count: number,
  supported: boolean,
  enabled = false,
) {
  let answer: Answer = null;
  try {
    answer =
      fallback !== undefined
        ? fallback
        : JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    // Missing or unavailable storage.
  }
  const result = promptAfterAdd(supported, enabled, answer, Date.now(), count);
  if (answer !== result.answer) saveAnswer(result.answer);
  return result.show;
}
export const reminderMinutes = [5, 10, 15, 30] as const;
