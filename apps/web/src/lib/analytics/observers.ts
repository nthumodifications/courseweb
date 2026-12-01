import { normalizeClientErrorName } from "@/lib/client-diagnostics";
import { trackEvent } from "./core";
import type { RouteAnalyticsMetadata } from "./routeMetadata";

const SCROLL_THRESHOLDS = [25, 50, 75, 90] as const;
type ScrollThreshold = (typeof SCROLL_THRESHOLDS)[number];

const DOWNLOAD_EXTENSIONS = new Set([
  "pdf",
  "ics",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "svg",
  "csv",
  "json",
  "zip",
  "xlsx",
  "xls",
  "docx",
  "doc",
  "pptx",
]);

const MAX_ENGAGEMENT_SECONDS = 3600;

export interface GlobalObserversHandle {
  notifyRouteChange: (nextRoute: RouteAnalyticsMetadata) => void;
  cleanup: () => void;
}

const getFileExtension = (pathname: string): string | null => {
  const segment = pathname.split("/").pop() ?? "";
  const dotIndex = segment.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === segment.length - 1) return null;
  return segment.slice(dotIndex + 1).toLowerCase();
};

const getLinkSection = (element: HTMLElement): string | undefined => {
  const landmark = element.closest(
    "[data-analytics-section], nav, header, footer, aside, [role='dialog'], main",
  );
  if (!landmark) return undefined;
  const explicit = landmark.getAttribute("data-analytics-section");
  if (explicit) return explicit;
  if (landmark.getAttribute("role") === "dialog") return "dialog";
  return landmark.tagName.toLowerCase();
};

const rateWebVital = (
  name: "LCP" | "INP" | "CLS" | "FCP" | "TTFB",
  value: number,
): "good" | "needs_improvement" | "poor" => {
  switch (name) {
    case "LCP":
      return value <= 2500
        ? "good"
        : value <= 4000
          ? "needs_improvement"
          : "poor";
    case "INP":
      return value <= 200
        ? "good"
        : value <= 500
          ? "needs_improvement"
          : "poor";
    case "CLS":
      return value <= 0.1
        ? "good"
        : value <= 0.25
          ? "needs_improvement"
          : "poor";
    case "FCP":
      return value <= 1800
        ? "good"
        : value <= 3000
          ? "needs_improvement"
          : "poor";
    case "TTFB":
      return value <= 800
        ? "good"
        : value <= 1800
          ? "needs_improvement"
          : "poor";
  }
};

/**
 * Installs app-wide passive activity observers:
 * - Outbound link clicks & file downloads
 * - SPA virtual page scroll depth (25/50/75/90%)
 * - Active visible dwell time per SPA route (flushed on leave / pagehide)
 * - Core Web Vitals (LCP, CLS, FCP, TTFB, INP) via native PerformanceObserver
 * - Network online/offline transitions
 * - Uncaught sanitized client exceptions (type/name only, never raw messages)
 */
export const installGlobalActivityObservers = (
  initialRoute: RouteAnalyticsMetadata,
): GlobalObserversHandle => {
  let currentRoute = initialRoute;
  const reachedThresholds = new Set<ScrollThreshold>();
  let maxScrollPercent = 0;

  let activeStartMs: number | null =
    typeof document !== "undefined" && document.visibilityState !== "hidden"
      ? Date.now()
      : null;
  let accumulatedActiveMs = 0;

  const pauseEngagementClock = () => {
    if (activeStartMs !== null) {
      accumulatedActiveMs += Math.max(0, Date.now() - activeStartMs);
      activeStartMs = null;
    }
  };

  const resumeEngagementClock = () => {
    if (
      activeStartMs === null &&
      typeof document !== "undefined" &&
      document.visibilityState !== "hidden"
    ) {
      activeStartMs = Date.now();
    }
  };

  const flushEngagement = (
    route: RouteAnalyticsMetadata,
    resetScroll: boolean,
  ) => {
    pauseEngagementClock();
    const engagedSeconds = Math.min(
      MAX_ENGAGEMENT_SECONDS,
      Math.round(accumulatedActiveMs / 1000),
    );
    accumulatedActiveMs = 0;

    if (engagedSeconds >= 1) {
      trackEvent(
        "page_engagement",
        {
          page_template: route.page_template,
          content_group: route.content_group,
          engaged_seconds: engagedSeconds,
          max_scroll_percent: maxScrollPercent,
        },
        { transportBeacon: true },
      );
    }

    if (resetScroll) {
      reachedThresholds.clear();
      maxScrollPercent = 0;
    }

    resumeEngagementClock();
  };

  // --- 1. Delegated Outbound Link & File Download Clicks ---
  const handleDocumentClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!anchor) return;

    const rawHref = anchor.getAttribute("href");
    if (
      !rawHref ||
      rawHref.startsWith("#") ||
      rawHref.startsWith("javascript:")
    ) {
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(anchor.href, window.location.href);
    } catch {
      return;
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return;
    }

    const extension = getFileExtension(parsed.pathname);
    const isDownload =
      anchor.hasAttribute("download") ||
      (extension !== null && DOWNLOAD_EXTENSIONS.has(extension));

    if (isDownload) {
      const downloadAttr = anchor.getAttribute("download");
      const fileName =
        (downloadAttr && downloadAttr.trim()) ||
        parsed.pathname.split("/").pop() ||
        "download";
      trackEvent("file_download", {
        file_extension: extension ?? "unknown",
        file_name: fileName,
        link_url: parsed.href,
      });
      return;
    }

    if (parsed.origin !== window.location.origin) {
      trackEvent(
        "click",
        {
          link_domain: parsed.hostname,
          link_url: parsed.href,
          outbound: true,
          link_section: getLinkSection(anchor),
        },
        { transportBeacon: true },
      );
    }
  };

  // --- 2. SPA Scroll Depth ---
  let scrollRafId: number | null = null;

  const evaluateScrollDepth = (target?: EventTarget | null) => {
    scrollRafId = null;
    let percent = 0;

    if (
      target &&
      target instanceof HTMLElement &&
      target !== document.documentElement &&
      target !== document.body &&
      target.scrollHeight > target.clientHeight + 200
    ) {
      percent = Math.round(
        ((target.scrollTop + target.clientHeight) / target.scrollHeight) * 100,
      );
    } else {
      const docEl = document.documentElement;
      const scrollableHeight = docEl.scrollHeight;
      const viewportHeight = window.innerHeight || docEl.clientHeight;
      if (scrollableHeight <= viewportHeight + 100) return;
      const scrollTop = window.scrollY || docEl.scrollTop || 0;
      percent = Math.round(
        ((scrollTop + viewportHeight) / scrollableHeight) * 100,
      );
    }

    const clamped = Math.max(0, Math.min(100, percent));
    if (clamped > maxScrollPercent) {
      maxScrollPercent = clamped;
    }

    for (const threshold of SCROLL_THRESHOLDS) {
      if (clamped >= threshold && !reachedThresholds.has(threshold)) {
        reachedThresholds.add(threshold);
        trackEvent("scroll", {
          percent_scrolled: threshold,
          page_template: currentRoute.page_template,
          content_group: currentRoute.content_group,
        });
      }
    }
  };

  const handleScroll = (event: Event) => {
    if (scrollRafId !== null) return;
    const scrollTarget = event.target;
    if (typeof window.requestAnimationFrame === "function") {
      scrollRafId = window.requestAnimationFrame(() =>
        evaluateScrollDepth(scrollTarget),
      );
    } else {
      evaluateScrollDepth(scrollTarget);
    }
  };

  // --- 3. Core Web Vitals (Zero-dependency PerformanceObserver) ---
  const observers: PerformanceObserver[] = [];
  let lcpValue: number | null = null;
  let clsValue = 0;
  let hasCls = false;
  let fcpValue: number | null = null;
  let inpValue: number | null = null;
  let vitalsFlushed = false;

  const flushWebVitals = () => {
    if (vitalsFlushed) return;
    vitalsFlushed = true;

    const emit = (
      metricName: "LCP" | "INP" | "CLS" | "FCP" | "TTFB",
      raw: number,
    ) => {
      const rounded =
        metricName === "CLS" ? Math.round(raw * 1000) / 1000 : Math.round(raw);
      trackEvent(
        "web_vital",
        {
          metric_name: metricName,
          metric_value: rounded,
          metric_rating: rateWebVital(metricName, raw),
          page_template: currentRoute.page_template,
        },
        { transportBeacon: true },
      );
    };

    if (lcpValue !== null) emit("LCP", lcpValue);
    if (hasCls) emit("CLS", clsValue);
    if (fcpValue !== null) emit("FCP", fcpValue);
    if (inpValue !== null) emit("INP", inpValue);

    try {
      const navEntry = performance.getEntriesByType?.("navigation")?.[0] as
        | PerformanceNavigationTiming
        | undefined;
      if (navEntry && navEntry.responseStart > 0) {
        emit("TTFB", navEntry.responseStart);
      }
    } catch {
      // Ignore unsupported performance timing APIs
    }
  };

  if (typeof PerformanceObserver !== "undefined") {
    const observe = (
      type: string,
      callback: (entries: PerformanceEntryList) => void,
    ) => {
      try {
        const observer = new PerformanceObserver((list) =>
          callback(list.getEntries()),
        );
        observer.observe({ type, buffered: true } as PerformanceObserverInit);
        observers.push(observer);
      } catch {
        // Entry type unsupported in this browser / environment
      }
    };

    observe("largest-contentful-paint", (entries) => {
      const last = entries[entries.length - 1];
      if (last) lcpValue = last.startTime;
    });

    observe("layout-shift", (entries) => {
      for (const entry of entries) {
        const shift = entry as PerformanceEntry & {
          value?: number;
          hadRecentInput?: boolean;
        };
        if (!shift.hadRecentInput && typeof shift.value === "number") {
          clsValue += shift.value;
          hasCls = true;
        }
      }
    });

    observe("paint", (entries) => {
      for (const entry of entries) {
        if (entry.name === "first-contentful-paint") {
          fcpValue = entry.startTime;
        }
      }
    });

    observe("event", (entries) => {
      for (const entry of entries) {
        if (entry.duration > 0) {
          inpValue =
            inpValue === null
              ? entry.duration
              : Math.max(inpValue, entry.duration);
        }
      }
    });
  }

  // --- 4. Visibility & Page Lifecycle ---
  const handleVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      flushEngagement(currentRoute, false);
      flushWebVitals();
    } else {
      resumeEngagementClock();
    }
  };

  const handlePageHide = () => {
    flushEngagement(currentRoute, false);
    flushWebVitals();
  };

  // --- 5. Network Online/Offline ---
  const handleOffline = () => {
    trackEvent("pwa_lifecycle", { action: "offline" });
  };
  const handleOnline = () => {
    trackEvent("pwa_lifecycle", { action: "online" });
  };

  // --- 6. Sanitized Uncaught Exceptions (error type ONLY, never message text) ---
  const handleWindowError = (event: ErrorEvent) => {
    const errorType = normalizeClientErrorName(event.error ?? event.type);
    trackEvent("exception", {
      description: `window_${errorType.toLowerCase()}`,
      fatal: false,
      error_type: errorType,
      error_source: "window_error",
    });
  };

  const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    const errorType = normalizeClientErrorName(event.reason);
    trackEvent("exception", {
      description: `rejection_${errorType.toLowerCase()}`,
      fatal: false,
      error_type: errorType,
      error_source: "unhandled_rejection",
    });
  };

  document.addEventListener("click", handleDocumentClick);
  window.addEventListener("scroll", handleScroll, { passive: true });
  document.addEventListener("scroll", handleScroll, {
    passive: true,
    capture: true,
  });
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("pagehide", handlePageHide);
  window.addEventListener("offline", handleOffline);
  window.addEventListener("online", handleOnline);
  window.addEventListener("error", handleWindowError);
  window.addEventListener("unhandledrejection", handleUnhandledRejection);

  return {
    notifyRouteChange: (nextRoute: RouteAnalyticsMetadata) => {
      flushEngagement(currentRoute, true);
      currentRoute = nextRoute;
    },
    cleanup: () => {
      flushEngagement(currentRoute, false);
      if (
        scrollRafId !== null &&
        typeof window.cancelAnimationFrame === "function"
      ) {
        window.cancelAnimationFrame(scrollRafId);
      }
      for (const observer of observers) {
        observer.disconnect();
      }
      document.removeEventListener("click", handleDocumentClick);
      window.removeEventListener("scroll", handleScroll);
      document.removeEventListener("scroll", handleScroll, { capture: true });
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("error", handleWindowError);
      window.removeEventListener(
        "unhandledrejection",
        handleUnhandledRejection,
      );
    },
  };
};
