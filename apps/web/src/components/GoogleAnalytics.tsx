import { useContext, useEffect, useRef } from "react";
import { useLocation, type Location } from "react-router-dom";
import { AuthContext } from "react-oidc-context";
import { useSettings } from "@/hooks/contexts/settings";
import { useTheme } from "@/hooks/contexts/theme";
import { isDialogClose } from "@/lib/pageViewTracking";
import {
  bootstrapAnalytics,
  installGlobalActivityObservers,
  resolveRouteMetadata,
  setAnalyticsConsent,
  setAnalyticsRouteContext,
  setAnalyticsUserId,
  setAnalyticsUserProperties,
  trackPageView,
  type GlobalObserversHandle,
} from "@/lib/analytics";

const getDisplayMode = (): "pwa_standalone" | "browser" => {
  if (typeof window === "undefined") return "browser";
  const standalone =
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true;
  return standalone ? "pwa_standalone" : "browser";
};

const GoogleAnalytics = () => {
  const location = useLocation();
  const { analytics, language, darkMode, homeCampus, pinnedApps } =
    useSettings();
  const { config: themeConfig } = useTheme();
  const auth = useContext(AuthContext);

  const isAuthenticated = Boolean(auth?.isAuthenticated);
  const authSubject = isAuthenticated
    ? (auth?.user?.profile?.sub ?? null)
    : null;

  const hasBootstrapped = useRef(false);
  const previousLocation = useRef<Location | null>(null);
  const lastTrackedUrl = useRef<string | undefined>(undefined);
  const observersRef = useRef<GlobalObserversHandle | null>(null);

  // 1. Bootstrap GA4 with Consent Mode v2 and react to consent toggle changes.
  useEffect(() => {
    if (!hasBootstrapped.current) {
      hasBootstrapped.current = true;
      bootstrapAnalytics(analytics);
      return;
    }
    setAnalyticsConsent(analytics);
  }, [analytics]);

  // 2. Sync pseudonymous SHA-256 hashed user_id when signed in / out or consent changes.
  useEffect(() => {
    void setAnalyticsUserId(analytics ? authSubject : null);
  }, [analytics, authSubject]);

  // 3. Sync low-cardinality GA4 User Properties.
  useEffect(() => {
    if (!analytics) return;
    setAnalyticsUserProperties({
      app_language: language,
      theme_mode: darkMode ? "dark" : "light",
      theme_preset: themeConfig.preset,
      is_authenticated: isAuthenticated,
      display_mode: getDisplayMode(),
      home_campus: homeCampus,
      pinned_apps_count: pinnedApps.length,
    });
  }, [
    analytics,
    language,
    darkMode,
    themeConfig.preset,
    isAuthenticated,
    homeCampus,
    pinnedApps.length,
  ]);

  // 4. Install passive global observers (outbound clicks, downloads, scroll, dwell, vitals, errors).
  useEffect(() => {
    const initialMetadata = resolveRouteMetadata(location);
    setAnalyticsRouteContext(initialMetadata);
    const handle = installGlobalActivityObservers(initialMetadata);
    observersRef.current = handle;
    return () => {
      handle.cleanup();
      observersRef.current = null;
      setAnalyticsRouteContext(null);
    };
    // Intentionally mounted once; route updates are pushed via notifyRouteChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 5. Formal GA4 SPA page_view tracking (deduplicates dialog close, sanitizes URLs).
  useEffect(() => {
    if (previousLocation.current === location) return;
    const previous = previousLocation.current;
    previousLocation.current = location;

    const metadata = resolveRouteMetadata(location);
    setAnalyticsRouteContext(metadata);

    if (isDialogClose(previous, location)) return;

    if (previous !== null) {
      observersRef.current?.notifyRouteChange(metadata);
    }

    const initialReferrer =
      typeof document !== "undefined" && document.referrer
        ? document.referrer
        : undefined;
    const pageReferrer =
      previous === null ? initialReferrer : lastTrackedUrl.current;

    const pageTitle =
      (typeof document !== "undefined" && document.title) || "NTHUMods";

    trackPageView({
      page_title: pageTitle,
      page_location: metadata.sanitized_location,
      page_path: metadata.sanitized_path,
      ...(pageReferrer ? { page_referrer: pageReferrer } : {}),
      content_group: metadata.content_group,
      page_template: metadata.page_template,
      page_section: metadata.page_section,
      app_language: metadata.locale === "none" ? language : metadata.locale,
      is_dialog: metadata.is_dialog,
    });

    lastTrackedUrl.current = metadata.sanitized_location;
  }, [location, language]);

  return null;
};

export default GoogleAnalytics;
