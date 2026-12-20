export {
  ANALYTICS_DEBUG_STORAGE_KEY,
  ANALYTICS_STORAGE_KEY,
  DEFAULT_GA_MEASUREMENT_ID,
  GA_MEASUREMENT_ID,
  GTAG_SCRIPT_ID,
  buildConsentParams,
  gaDisableKey,
  isAnalyticsDebugEnabled,
  readStoredAnalyticsConsent,
  shouldLoadGtagScript,
} from "./config";

export {
  GA4_MAX_CUSTOM_PARAMS,
  GA4_MAX_EVENT_NAME_LENGTH,
  GA4_MAX_PARAM_KEY_LENGTH,
  GA4_MAX_PARAM_VALUE_LENGTH,
  GA4_MAX_REFERRER_LENGTH,
  GA4_MAX_URL_VALUE_LENGTH,
  bucketCount,
  hashUserId,
  isValidEventName,
  redactSensitiveText,
  sanitizeEventParams,
  sanitizeParamValue,
  sanitizeUrlString,
} from "./sanitize";

export {
  classifyPathname,
  resolveRouteMetadata,
  type ContentGroup,
  type RouteAnalyticsMetadata,
} from "./routeMetadata";

export {
  type AnalyticsEventMap,
  type AnalyticsEventName,
  type AnalyticsUserProperties,
} from "./schema";

export {
  bootstrapAnalytics,
  isAnalyticsActive,
  resetAnalyticsForTest,
  setAnalyticsConsent,
  setAnalyticsRouteContext,
  setAnalyticsUserId,
  setAnalyticsUserProperties,
  trackEvent,
  trackPageView,
  type GtagFn,
  type TrackEventOptions,
} from "./core";

export {
  FEATURE_BUCKETS,
  GA4_CUSTOM_DEFINITIONS,
  INTERACTION_TYPES,
  contentGroupToFeatureBucket,
  resolveFeatureBucket,
  resolveInteractionType,
  type FeatureBucket,
  type InteractionType,
} from "./taxonomy";

export {
  installGlobalActivityObservers,
  type GlobalObserversHandle,
} from "./observers";
