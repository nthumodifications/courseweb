import {
  GA_MEASUREMENT_ID,
  GTAG_SCRIPT_ID,
  buildConsentParams,
  gaDisableKey,
  isAnalyticsDebugEnabled,
  readStoredAnalyticsConsent,
  shouldLoadGtagScript,
} from "./config";
import { hashUserId, isValidEventName, sanitizeEventParams } from "./sanitize";
import type { RouteAnalyticsMetadata } from "./routeMetadata";
import type {
  AnalyticsEventMap,
  AnalyticsEventName,
  AnalyticsUserProperties,
} from "./schema";
import { resolveFeatureBucket, resolveInteractionType } from "./taxonomy";

type GtagCommand = "js" | "config" | "event" | "set" | "consent";
export type GtagFn = (command: GtagCommand, ...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: GtagFn;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

let consentGranted: boolean | null = null;
let initialized = false;
let scriptInjected = false;
let currentHashedUserId: string | null = null;
let userIdRequestSeq = 0;
let lastUserProperties: Record<string, string | number | boolean> = {};
let currentRouteContext: RouteAnalyticsMetadata | null = null;

/**
 * Updates the active route metadata used to auto-enrich all subsequent events
 * with canonical `page_template` and fallback `feature_bucket` dimensions.
 */
export const setAnalyticsRouteContext = (
  route: RouteAnalyticsMetadata | null,
): void => {
  currentRouteContext = route;
};

const getConsentState = (): boolean => {
  if (consentGranted === null) {
    consentGranted = readStoredAnalyticsConsent();
  }
  return consentGranted;
};

const ensureGtagStub = (): GtagFn | null => {
  if (typeof window === "undefined") return null;
  if (typeof window.gtag === "function") {
    return window.gtag;
  }
  window.dataLayer = window.dataLayer || [];
  // Official gtag stub MUST push the `arguments` object (not an array) so
  // gtag.js recognizes queued commands when the external script finishes loading.
  const gtagStub: GtagFn = function () {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer?.push(arguments);
  };
  window.gtag = gtagStub;
  return gtagStub;
};

const injectGtagScript = (): void => {
  if (typeof document === "undefined" || scriptInjected) return;
  if (!GA_MEASUREMENT_ID || !shouldLoadGtagScript()) return;
  if (document.getElementById(GTAG_SCRIPT_ID)) {
    scriptInjected = true;
    return;
  }

  const script = document.createElement("script");
  script.id = GTAG_SCRIPT_ID;
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`;
  document.head.appendChild(script);
  scriptInjected = true;
};

const syncDisableFlag = (granted: boolean): void => {
  if (typeof window === "undefined" || !GA_MEASUREMENT_ID) return;
  const key = gaDisableKey(GA_MEASUREMENT_ID) as `ga-disable-${string}`;
  window[key] = !granted;
};

/**
 * Bootstraps GA4 using the formal Consent Mode v2 + manual SPA page_view pattern.
 * Safe to call multiple times; subsequent calls only update consent if needed.
 */
export const bootstrapAnalytics = (analyticsGranted: boolean): void => {
  if (typeof window === "undefined" || !GA_MEASUREMENT_ID) return;

  consentGranted = analyticsGranted;
  syncDisableFlag(analyticsGranted);

  if (!analyticsGranted && !initialized) {
    // Respect opt-out before loading any Google script.
    return;
  }

  const gtag = ensureGtagStub();
  if (!gtag) return;

  if (!initialized) {
    initialized = true;
    const debug = isAnalyticsDebugEnabled();

    gtag("consent", "default", buildConsentParams(analyticsGranted));
    gtag("js", new Date());
    gtag("config", GA_MEASUREMENT_ID, {
      send_page_view: false,
      anonymize_ip: true,
      ...(debug ? { debug_mode: true } : {}),
    });
  }

  if (analyticsGranted) {
    injectGtagScript();
  }
};

/**
 * Updates Google Consent Mode v2 and client-side gating when the user toggles
 * Settings -> Privacy -> Analytics.
 */
export const setAnalyticsConsent = (granted: boolean): void => {
  if (typeof window === "undefined") return;

  const previous = consentGranted;
  consentGranted = granted;
  syncDisableFlag(granted);

  if (granted && !initialized) {
    bootstrapAnalytics(true);
    return;
  }

  if (typeof window.gtag !== "function") return;

  if (previous !== granted) {
    window.gtag("consent", "update", buildConsentParams(granted));
  }

  if (!granted) {
    userIdRequestSeq += 1;
    if (currentHashedUserId !== null) {
      currentHashedUserId = null;
      window.gtag("set", { user_id: null });
    }
  } else {
    injectGtagScript();
  }
};

export const isAnalyticsActive = (): boolean =>
  typeof window !== "undefined" &&
  Boolean(GA_MEASUREMENT_ID) &&
  getConsentState() &&
  typeof window.gtag === "function";

/**
 * Sets a pseudonymous SHA-256 hashed GA4 user_id for signed-in users,
 * or clears it on sign-out / analytics opt-out.
 */
export const setAnalyticsUserId = async (
  rawSubject: string | null | undefined,
): Promise<void> => {
  const seq = ++userIdRequestSeq;

  if (typeof window === "undefined") return;

  if (!rawSubject || !getConsentState()) {
    if (currentHashedUserId !== null) {
      currentHashedUserId = null;
      if (typeof window.gtag === "function") {
        window.gtag("set", { user_id: null });
      }
    }
    return;
  }

  const hashed = await hashUserId(rawSubject);
  if (seq !== userIdRequestSeq || !getConsentState()) return;
  if (!hashed || hashed === currentHashedUserId) return;

  currentHashedUserId = hashed;
  if (typeof window.gtag === "function") {
    window.gtag("set", { user_id: hashed });
  }
};

/**
 * Syncs low-cardinality, non-PII GA4 User Properties (only sending diffs).
 */
export const setAnalyticsUserProperties = (
  properties: AnalyticsUserProperties,
): void => {
  if (!isAnalyticsActive()) return;

  const sanitized = sanitizeEventParams(properties as Record<string, unknown>);
  const diff: Record<string, string | number | boolean> = {};
  let hasChange = false;

  for (const [key, value] of Object.entries(sanitized)) {
    if (lastUserProperties[key] !== value) {
      diff[key] = value;
      lastUserProperties[key] = value;
      hasChange = true;
    }
  }

  if (hasChange && typeof window.gtag === "function") {
    window.gtag("set", "user_properties", diff);
  }
};

export interface TrackEventOptions {
  transportBeacon?: boolean;
}

/**
 * Sends a formal, validated, PII-scrubbed GA4 event.
 * Automatically enriches every event with canonical `feature_bucket`,
 * `interaction_type`, and current `page_template` dimensions so downstream
 * GA4 queries / AI agents can slice all usage consistently.
 */
export const trackEvent = <K extends AnalyticsEventName>(
  eventName: K,
  params: AnalyticsEventMap[K],
  options?: TrackEventOptions,
): void => {
  if (!isAnalyticsActive()) return;
  if (!isValidEventName(eventName)) return;

  const featureBucket = resolveFeatureBucket(
    eventName,
    params,
    currentRouteContext,
  );
  const interactionType = resolveInteractionType(eventName, params);

  const enriched: Record<string, unknown> = {
    feature_bucket: featureBucket,
    interaction_type: interactionType,
    ...(currentRouteContext && !("page_template" in (params as object))
      ? { page_template: currentRouteContext.page_template }
      : {}),
    ...(params as Record<string, unknown>),
  };

  const sanitized = sanitizeEventParams(enriched);
  if (options?.transportBeacon) {
    sanitized.transport_type = "beacon";
  }
  if (isAnalyticsDebugEnabled()) {
    sanitized.debug_mode = true;
  }

  window.gtag?.("event", eventName, sanitized);
};

/**
 * Sends an explicit GA4 `page_view` event (formal SPA pattern).
 */
export const trackPageView = (params: AnalyticsEventMap["page_view"]): void => {
  trackEvent("page_view", params);
};

/**
 * Test-only state reset helper.
 */
export const resetAnalyticsForTest = (): void => {
  consentGranted = null;
  initialized = false;
  scriptInjected = false;
  currentHashedUserId = null;
  userIdRequestSeq = 0;
  lastUserProperties = {};
  currentRouteContext = null;
};
