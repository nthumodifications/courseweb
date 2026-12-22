import { expect, test } from "bun:test";
import { installVariant, shouldShowHint } from "./installLogic";

const browser = {
  standalone: false,
  native: false,
  userAgent: "Chrome/130",
  touchPoints: 0,
  hasPrompt: true,
};
const eligible = {
  variant: installVariant(browser),
  returning: true,
  seen: false,
  blocked: false,
};

test("only returning visitors with no competing dialog see an automatic hint once", () => {
  expect(shouldShowHint(eligible)).toBe(true);
  for (const change of [
    { returning: false },
    { seen: true },
    { blocked: true },
    { variant: null },
  ]) {
    expect(shouldShowHint({ ...eligible, ...change })).toBe(false);
  }
});

test("installed, native and unsupported browsers are excluded", () => {
  for (const change of [
    { standalone: true },
    { native: true },
    { hasPrompt: false },
  ]) {
    expect(installVariant({ ...browser, ...change })).toBeNull();
  }
});

test("use the deferred prompt or platform-specific iOS instructions", () => {
  expect(installVariant(browser)).toBe("prompt");
  const ios = (userAgent: string) =>
    installVariant({ ...browser, hasPrompt: false, touchPoints: 5, userAgent });
  expect(ios("iPhone Version/17.0 Mobile Safari/604.1")).toBe("safari");
  expect(ios("Macintosh Version/17.0 Safari/605.1")).toBe("safari");
  for (const ua of [
    "CriOS/120 Mobile Safari/604.1",
    "Version/16.0 Safari/604.1 Line/12",
    "Instagram",
  ]) {
    expect(ios("iPhone " + ua)).toBe("browser");
  }
});
