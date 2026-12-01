import { afterEach, describe, expect, test } from "bun:test";
import { installTestDom } from "@/testDom";
import {
  FEATURE_BUCKETS,
  GA4_CUSTOM_DEFINITIONS,
  GA_MEASUREMENT_ID,
  INTERACTION_TYPES,
  bootstrapAnalytics,
  bucketCount,
  classifyPathname,
  gaDisableKey,
  hashUserId,
  installGlobalActivityObservers,
  isAnalyticsActive,
  redactSensitiveText,
  resetAnalyticsForTest,
  sanitizeEventParams,
  sanitizeUrlString,
  setAnalyticsConsent,
  setAnalyticsRouteContext,
  setAnalyticsUserId,
  setAnalyticsUserProperties,
  trackEvent,
} from "./index";

type GtagCall = [string, ...unknown[]];

let activeDom: ReturnType<typeof installTestDom> | undefined;
let calls: GtagCall[] = [];

const setupWindowWithGtag = (path = "/en/courses") => {
  activeDom = installTestDom(path);
  calls = [];
  (globalThis.window as typeof window & { gtag?: unknown }).gtag = (
    ...args: GtagCall
  ) => calls.push(args);
};

afterEach(() => {
  resetAnalyticsForTest();
  calls = [];
  activeDom?.restore();
  activeDom = undefined;
});

describe("analytics/sanitize", () => {
  test("redacts emails, JWTs, and API key prefixes", () => {
    expect(redactSensitiveText("contact user@nthu.edu.tw please")).toBe(
      "contact [redacted_email] please",
    );
    expect(
      redactSensitiveText(
        "token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123",
      ),
    ).toBe("token [redacted_token]");
    expect(redactSensitiveText("key sk-1234567890abcdef")).toBe(
      "key [redacted_secret]",
    );
  });

  test("strips sensitive query parameters from URLs while preserving benign params", () => {
    const cleaned = sanitizeUrlString(
      "https://nthumods.com/auth/callback?code=secret&token=abc&semester=11510&email=a@b.com",
    );
    expect(cleaned).toBe("https://nthumods.com/auth/callback?semester=11510");
  });

  test("enforces GA4 flat primitives, param limits, and string truncation", () => {
    const params = sanitizeEventParams({
      valid_str: "x".repeat(150),
      valid_num: 42,
      valid_bool: true,
      nested_obj: { a: 1 },
      nan_num: Number.NaN,
      empty_str: "   ",
      "Invalid-Key": "nope",
    });

    expect(params.valid_str).toHaveLength(100);
    expect(params.valid_num).toBe(42);
    expect(params.valid_bool).toBe(true);
    expect("nested_obj" in params).toBe(false);
    expect("nan_num" in params).toBe(false);
    expect("empty_str" in params).toBe(false);
    expect("Invalid-Key" in params).toBe(false);
  });

  test("hashes OIDC subject into deterministic 32-char hex without leaking raw subject", async () => {
    const raw = "112062101-nthu-oidc-subject";
    const hashA = await hashUserId(raw);
    const hashB = await hashUserId(raw);
    const hashOther = await hashUserId("different-subject");

    expect(hashA).toMatch(/^[0-9a-f]{32}$/);
    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(hashOther);
    expect(hashA).not.toContain("112062101");
  });

  test("buckets counts cleanly", () => {
    expect(bucketCount(0)).toBe("0");
    expect(bucketCount(2)).toBe("1-3");
    expect(bucketCount(5)).toBe("4-6");
    expect(bucketCount(8)).toBe("7-9");
    expect(bucketCount(12)).toBe("10+");
  });
});

describe("analytics/routeMetadata", () => {
  test("classifies localized and dynamic routes into canonical templates and content groups", () => {
    expect(classifyPathname("/zh/courses/11510-CS%201010%201")).toEqual({
      locale: "zh",
      page_template: "/courses/:courseId",
      content_group: "courses",
      page_section: "course_detail",
    });
    expect(classifyPathname("/en/timetable/share/abc123")).toEqual({
      locale: "en",
      page_template: "/timetable/share/:shareId",
      content_group: "timetable",
      page_section: "timetable_share",
    });
    expect(classifyPathname("/zh-cn/student/planner")).toEqual({
      locale: "zh-cn",
      page_template: "/student/planner",
      content_group: "student_tools",
      page_section: "graduation_planner",
    });
    expect(classifyPathname("/en/bus/main/red")).toEqual({
      locale: "en",
      page_template: "/bus/:route/:line",
      content_group: "bus",
      page_section: "bus_line",
    });
    expect(classifyPathname("/en/non-existent-route")).toEqual({
      locale: "en",
      page_template: "/not-found",
      content_group: "other",
      page_section: "not_found",
    });
  });
});

describe("analytics/core Consent Mode v2, user_id, and user properties", () => {
  test("respects initial opt-out without calling config or emitting events", () => {
    setupWindowWithGtag();
    bootstrapAnalytics(false);

    expect(
      window[gaDisableKey(GA_MEASUREMENT_ID) as `ga-disable-${string}`],
    ).toBe(true);
    expect(isAnalyticsActive()).toBe(false);
    expect(calls).toHaveLength(0);

    trackEvent("app_launch", {
      app_id: "bus",
      launch_source: "apps_page",
      is_external: false,
    });
    expect(calls).toHaveLength(0);
  });

  test("toggles consent dynamically, updates Consent Mode v2, and clears user_id on opt-out", async () => {
    setupWindowWithGtag();
    bootstrapAnalytics(true);

    expect(calls[0]).toEqual([
      "consent",
      "default",
      {
        analytics_storage: "granted",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        functionality_storage: "granted",
        security_storage: "granted",
      },
    ]);

    await setAnalyticsUserId("student-sub-999");
    const setUidCall = calls.find(
      ([cmd, payload]) =>
        cmd === "set" &&
        typeof payload === "object" &&
        payload !== null &&
        "user_id" in (payload as Record<string, unknown>),
    );
    expect(setUidCall).toBeDefined();
    expect((setUidCall?.[1] as { user_id: string }).user_id).toMatch(
      /^[0-9a-f]{32}$/,
    );

    // Opt out at runtime
    setAnalyticsConsent(false);
    expect(
      window[gaDisableKey(GA_MEASUREMENT_ID) as `ga-disable-${string}`],
    ).toBe(true);
    expect(calls).toContainEqual([
      "consent",
      "update",
      {
        analytics_storage: "denied",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        functionality_storage: "granted",
        security_storage: "granted",
      },
    ]);
    expect(calls).toContainEqual(["set", { user_id: null }]);

    const countBefore = calls.length;
    trackEvent("app_launch", {
      app_id: "bus",
      launch_source: "apps_page",
      is_external: false,
    });
    expect(calls).toHaveLength(countBefore);
  });

  test("diffs user_properties so unchanged properties are not re-sent", () => {
    setupWindowWithGtag();
    bootstrapAnalytics(true);

    setAnalyticsUserProperties({
      app_language: "en",
      theme_mode: "dark",
      is_authenticated: true,
    });
    setAnalyticsUserProperties({
      app_language: "en",
      theme_mode: "dark",
      is_authenticated: true,
    });
    setAnalyticsUserProperties({
      app_language: "en",
      theme_mode: "light",
      is_authenticated: true,
    });

    const propCalls = calls.filter(
      ([cmd, target]) => cmd === "set" && target === "user_properties",
    );
    expect(propCalls).toHaveLength(2);
    expect(propCalls[0]?.[2]).toEqual({
      app_language: "en",
      theme_mode: "dark",
      is_authenticated: true,
    });
    expect(propCalls[1]?.[2]).toEqual({
      theme_mode: "light",
    });
  });
});

describe("analytics/observers", () => {
  test("captures outbound link clicks, file downloads, offline/online, and sanitized window errors", () => {
    setupWindowWithGtag("/en/courses");
    bootstrapAnalytics(true);

    const handle = installGlobalActivityObservers({
      locale: "en",
      page_template: "/courses",
      content_group: "courses",
      page_section: "course_search",
      is_dialog: false,
      sanitized_path: "/en/courses",
      sanitized_location: "https://nthumods.com/en/courses",
    });

    // Outbound link click
    const externalLink = document.createElement("a");
    externalLink.href = "https://github.com/nthumodifications/courseweb";
    document.body.appendChild(externalLink);
    externalLink.dispatchEvent(
      new window.MouseEvent("click", { bubbles: true }),
    );

    // File download click
    const pdfLink = document.createElement("a");
    pdfLink.href = "https://nthumods.com/files/syllabus-11510.pdf";
    document.body.appendChild(pdfLink);
    pdfLink.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));

    // Network offline / online
    window.dispatchEvent(new window.Event("offline"));
    window.dispatchEvent(new window.Event("online"));

    // Sanitized error (must NOT include secret text from error.message)
    const err = new TypeError("super-secret-token-value");
    window.dispatchEvent(
      new window.ErrorEvent("error", { error: err, message: err.message }),
    );

    handle.cleanup();

    const eventCalls = calls.filter(([cmd]) => cmd === "event");
    expect(eventCalls).toContainEqual([
      "event",
      "click",
      expect.objectContaining({
        link_domain: "github.com",
        outbound: true,
        transport_type: "beacon",
      }),
    ]);
    expect(eventCalls).toContainEqual([
      "event",
      "file_download",
      expect.objectContaining({
        file_extension: "pdf",
        file_name: "syllabus-11510.pdf",
      }),
    ]);
    expect(eventCalls).toContainEqual([
      "event",
      "pwa_lifecycle",
      expect.objectContaining({
        action: "offline",
        feature_bucket: "platform_health",
        interaction_type: "error_perf",
      }),
    ]);
    expect(eventCalls).toContainEqual([
      "event",
      "pwa_lifecycle",
      expect.objectContaining({
        action: "online",
        feature_bucket: "platform_health",
        interaction_type: "error_perf",
      }),
    ]);
    expect(eventCalls).toContainEqual([
      "event",
      "exception",
      expect.objectContaining({
        description: "window_typeerror",
        error_type: "TypeError",
        error_source: "window_error",
        fatal: false,
      }),
    ]);
    expect(JSON.stringify(calls)).not.toContain("super-secret-token-value");
  });
});

describe("analytics/taxonomy AI-agent universal bucketing", () => {
  test("auto-enriches every event with feature_bucket, interaction_type, and current page_template", () => {
    setupWindowWithGtag("/en/timetable");
    bootstrapAnalytics(true);
    setAnalyticsRouteContext({
      locale: "en",
      page_template: "/timetable",
      content_group: "timetable",
      page_section: "timetable_builder",
      is_dialog: false,
      sanitized_path: "/en/timetable",
      sanitized_location: "http://localhost/en/timetable",
    });

    trackEvent("search", {
      search_term: "machine learning",
      search_scope: "courses",
      results_count: 0,
      has_results: false,
    });
    trackEvent("ai_chat_action", {
      action: "error",
      error_code: "quota",
    });
    trackEvent("timetable_course_change", {
      action: "add",
      course_id: "11510-CS 1010 01",
      semester: "11510",
    });

    const events = calls.filter(([cmd]) => cmd === "event");
    expect(events[0]).toEqual([
      "event",
      "search",
      expect.objectContaining({
        feature_bucket: "courses",
        interaction_type: "search_filter",
        page_template: "/timetable",
        has_results: false,
        results_count: 0,
      }),
    ]);
    expect(events[1]).toEqual([
      "event",
      "ai_chat_action",
      expect.objectContaining({
        feature_bucket: "ai_chat",
        interaction_type: "error_perf",
        page_template: "/timetable",
        error_code: "quota",
      }),
    ]);
    expect(events[2]).toEqual([
      "event",
      "timetable_course_change",
      expect.objectContaining({
        feature_bucket: "timetable",
        interaction_type: "create_modify",
        page_template: "/timetable",
      }),
    ]);
  });

  test("keeps GA4 custom definitions within standard free-tier quotas", () => {
    expect(FEATURE_BUCKETS.length).toBeLessThanOrEqual(15);
    expect(INTERACTION_TYPES.length).toBeLessThanOrEqual(8);
    expect(
      GA4_CUSTOM_DEFINITIONS.eventScopedDimensions.length,
    ).toBeLessThanOrEqual(50);
    expect(
      GA4_CUSTOM_DEFINITIONS.userScopedDimensions.length,
    ).toBeLessThanOrEqual(25);
    expect(
      GA4_CUSTOM_DEFINITIONS.eventScopedMetrics.length,
    ).toBeLessThanOrEqual(50);
  });
});
