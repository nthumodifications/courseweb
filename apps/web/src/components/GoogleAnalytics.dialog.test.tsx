import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "bun:test";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import GoogleAnalytics from "./GoogleAnalytics";
import { resetAnalyticsForTest } from "@/lib/analytics";
import { installTestDom } from "@/testDom";

type GtagCall = [string, ...unknown[]];

const calls: GtagCall[] = [];

let active: ReturnType<typeof installTestDom> | undefined;
let activeRouter: ReturnType<typeof createMemoryRouter> | undefined;
let activeRoot: ReturnType<typeof createRoot> | undefined;

const renderRouter = (initialEntry = "/en/courses") => {
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: createElement(GoogleAnalytics),
      },
    ],
    { initialEntries: [initialEntry] },
  );
  const root = createRoot(document.createElement("div"));
  activeRouter = router;
  activeRoot = root;
  act(() => {
    root.render(createElement(RouterProvider, { router }));
  });
  return { router, root };
};

const dialogState = {
  dialog: {
    background: {
      pathname: "/en/courses",
      search: "",
      hash: "",
      key: "background",
    },
  },
};

describe("Google Analytics SPA page views and dialogs", () => {
  afterEach(() => {
    act(() => activeRoot?.unmount());
    activeRouter?.dispose();
    activeRoot = undefined;
    activeRouter = undefined;
    calls.length = 0;
    resetAnalyticsForTest();
    window.dataLayer = [];
    document.body.innerHTML = "";
    document.head.innerHTML = "";
    active?.restore();
    active = undefined;
  });

  test("configures GA4 with send_page_view: false, Consent Mode v2, and tracks each dialog step once (not close)", async () => {
    active = installTestDom("/en/courses");
    window.dataLayer = [];
    (globalThis.window as typeof window & { gtag?: unknown }).gtag = (
      ...args: GtagCall
    ) => calls.push(args);

    const { router } = renderRouter("/en/courses");
    await act(async () => {});
    await act(async () =>
      router.navigate("/en/courses/11410-CS%201010%201", {
        state: dialogState,
      }),
    );
    await act(async () =>
      router.navigate("/en/courses/instructor/Alice", {
        state: dialogState,
      }),
    );
    await act(async () =>
      router.navigate("/en/courses/11410-CS%201010%201", {
        state: dialogState,
      }),
    );
    await act(async () => router.navigate("/en/courses"));

    // Consent default MUST run before config, and config MUST only run once with send_page_view: false.
    const consentDefaultIndex = calls.findIndex(
      ([cmd, action]) => cmd === "consent" && action === "default",
    );
    const configCalls = calls.filter(([cmd]) => cmd === "config");
    const configIndex = calls.findIndex(([cmd]) => cmd === "config");
    expect(consentDefaultIndex).toBeGreaterThanOrEqual(0);
    expect(configIndex).toBeGreaterThan(consentDefaultIndex);
    expect(configCalls).toHaveLength(1);
    expect(configCalls[0]?.[2]).toMatchObject({
      send_page_view: false,
      anonymize_ip: true,
    });

    const pageViewCalls = calls
      .filter(([cmd, name]) => cmd === "event" && name === "page_view")
      .map(([, , params]) => params as Record<string, unknown>);

    expect(pageViewCalls.map((p) => p.page_path)).toEqual([
      "/en/courses",
      "/en/courses/11410-CS%201010%201",
      "/en/courses/instructor/Alice",
      "/en/courses/11410-CS%201010%201",
    ]);

    expect(pageViewCalls[0]).toMatchObject({
      content_group: "courses",
      page_template: "/courses",
      page_section: "course_search",
      app_language: "en",
      is_dialog: false,
    });
    expect(pageViewCalls[1]).toMatchObject({
      content_group: "courses",
      page_template: "/courses/:courseId",
      page_section: "course_detail",
      is_dialog: true,
      page_referrer: `${window.location.origin}/en/courses`,
    });
    expect(pageViewCalls[2]).toMatchObject({
      page_template: "/courses/instructor/:name",
      page_section: "instructor_profile",
      is_dialog: true,
    });
  });

  test("strips sensitive OAuth query params from page_view URLs", async () => {
    active = installTestDom("/auth/callback?code=secret123&state=xyz&tab=ok");
    (globalThis.window as typeof window & { gtag?: unknown }).gtag = (
      ...args: GtagCall
    ) => calls.push(args);

    renderRouter("/auth/callback?code=secret123&state=xyz&tab=ok");
    await act(async () => {});

    const pageView = calls.find(
      ([cmd, name]) => cmd === "event" && name === "page_view",
    )?.[2] as Record<string, unknown>;

    expect(pageView.page_path).toBe("/auth/callback?tab=ok");
    expect(String(pageView.page_location)).not.toContain("secret123");
    expect(String(pageView.page_location)).not.toContain("xyz");
    expect(pageView.content_group).toBe("auth");
  });
});
