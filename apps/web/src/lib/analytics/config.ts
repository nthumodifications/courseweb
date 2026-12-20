export const DEFAULT_GA_MEASUREMENT_ID = "G-WX2Y030ZGR";

export const GA_MEASUREMENT_ID: string =
  import.meta.env.VITE_GA_MEASUREMENT_ID?.trim() || DEFAULT_GA_MEASUREMENT_ID;

export const ANALYTICS_STORAGE_KEY = "analytics";
export const ANALYTICS_DEBUG_STORAGE_KEY = "ga_debug";
export const ANALYTICS_USER_ID_SALT = "nthumods-ga4-user-v1:";

export const GTAG_SCRIPT_ID = "nthumods-ga4-gtag";

export type ConsentState = "granted" | "denied";

export interface GtagConsentParams {
  analytics_storage: ConsentState;
  ad_storage: "denied";
  ad_user_data: "denied";
  ad_personalization: "denied";
  functionality_storage: "granted";
  security_storage: "granted";
}

export const buildConsentParams = (
  analyticsGranted: boolean,
): GtagConsentParams => ({
  analytics_storage: analyticsGranted ? "granted" : "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  functionality_storage: "granted",
  security_storage: "granted",
});

export const isAnalyticsDebugEnabled = (): boolean => {
  if (typeof window === "undefined") return false;
  if (import.meta.env.VITE_GA_DEBUG === "true") return true;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("ga_debug") === "1" || params.get("debug_mode") === "1") {
      return true;
    }
    return window.localStorage.getItem(ANALYTICS_DEBUG_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};

export const shouldLoadGtagScript = (): boolean =>
  import.meta.env.PROD || isAnalyticsDebugEnabled();

export const readStoredAnalyticsConsent = (): boolean => {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(ANALYTICS_STORAGE_KEY);
    if (raw === null) return true;
    const parsed = JSON.parse(raw);
    return parsed !== false;
  } catch {
    return true;
  }
};

export const gaDisableKey = (
  measurementId: string = GA_MEASUREMENT_ID,
): string => `ga-disable-${measurementId}`;
