# Google Analytics 4 (GA4) Setup & AI-Agent Taxonomy

## Architecture

NTHUMods uses a direct, formal **Google Analytics 4 (`gtag.js`)** integration with **Google Consent Mode v2** — without Google Tag Manager double-loading.

- **Measurement ID**: `G-WX2Y030ZGR` (public default in `apps/web/src/lib/analytics/config.ts`, overridable via `VITE_GA_MEASUREMENT_ID`). Do not put private credentials in any `VITE_*` variable.
- **Bootstrap & Lifecycle**: Mounted once at the router root in `apps/web/src/layouts/AppProviders.tsx` via `<GoogleAnalytics />` (`apps/web/src/components/GoogleAnalytics.tsx`).
- **Script loading**: `gtag.js` is injected asynchronously only in production (`import.meta.env.PROD`) or when debug mode is explicitly enabled (`VITE_GA_DEBUG=true`, `?ga_debug=1`, or `localStorage.ga_debug = "1"`), and never when the user has opted out in **Settings → Privacy → Analytics**.

## Consent Mode v2 & Privacy

- Before `gtag("config", ...)`, the bootstrap emits `gtag("consent", "default", ...)` with `ad_storage`, `ad_user_data`, and `ad_personalization` permanently set to `"denied"`, and `analytics_storage` matching the user's Settings preference.
- Toggling **Settings → Privacy → Analytics** sets `window["ga-disable-<id>"]`, emits `gtag("consent", "update", ...)`, clears `user_id`, and gates all client-side event emissions.
- **Pseudonymous cross-device `user_id`**: When signed in and consented, the OIDC `sub` is hashed client-side using domain-salted SHA-256 (`nthumods-ga4-user-v1:`) via Web Crypto (`crypto.subtle.digest`) and sent as a 32-char hex `user_id`. Raw subjects, student IDs, emails, tokens, and API keys are never transmitted.
- **Payload Sanitizer (`apps/web/src/lib/analytics/sanitize.ts`)**: Enforces GA4 limits (40-char event/param names, 100-char string values, 1000-char URLs, max 25 params, flat primitives only), strips sensitive query params (`code`, `state`, `token`, `api_key`, `email`, etc.), and redacts emails, JWTs, and secret key prefixes.

## Universal Usage Bucketing (AI-Agent Ready)

Every event emitted through `trackEvent()` / `trackPageView()` is automatically enriched in `apps/web/src/lib/analytics/core.ts` using `apps/web/src/lib/analytics/taxonomy.ts` with three low-cardinality, finite-enum dimensions:

1. **`feature_bucket`** (12 canonical product pillars):
   - `courses`, `timetable`, `today_calendar`, `bus`, `campus_map_venues`, `campus_life`, `ai_chat`, `student_tools`, `navigation_shell`, `settings_account`, `community_sharing`, `platform_health`
2. **`interaction_type`** (6 canonical behavioral buckets):
   - `view`, `search_filter`, `create_modify`, `navigate_select`, `share_export`, `error_perf`
3. **`page_template`** (normalized route pattern, e.g. `/courses`, `/courses/:courseId`, `/timetable`, `/bus/:route/:line`, `/student/planner`)

This lets an AI analytics agent querying the **GA4 Data API** or **BigQuery GA4 Export** make product decisions with consistent cross-feature queries:

- **Feature adoption & active share**: Group `activeUsers`, `eventCount`, and `engaged_seconds` by `feature_bucket`.
- **Depth vs passive browsing**: Cross-tab `feature_bucket × interaction_type`.
- **Unmet search demand**: Filter `eventName = "search"` with `has_results = "false"`, grouped by `search_scope` and `search_term`.
- **Friction & stability triage**: Group `exception` (`error_type`), `web_vital` (`metric_name`, `metric_rating`), and `ai_chat_action` (`error_code`, `latency_ms`) by `feature_bucket` and `page_template`.
- **Cohort slicing**: Slice any metric by user-scoped properties (`display_mode`, `is_authenticated`, `app_language`, `timetable_courses_bucket`, `home_campus`).

## GA4 Admin Custom Definitions (`GA4_CUSTOM_DEFINITIONS`)

Register these in **GA4 Admin → Data display → Custom definitions** (all within GA4 standard free-tier quotas: 25/50 event dimensions, 8/25 user dimensions, 10/50 metrics; BigQuery exports all parameters automatically):

- **Event-scoped custom dimensions (25)**: `feature_bucket`, `interaction_type`, `page_template`, `page_section`, `action`, `search_scope`, `has_results`, `semester`, `filter_type`, `service`, `app_id`, `launch_source`, `nav_surface`, `export_format`, `view_type`, `view_mode`, `open_mode`, `setting_category`, `setting_name`, `error_type`, `error_code`, `metric_name`, `metric_rating`, `is_dialog`, `detail`
- **User-scoped custom dimensions (8)**: `app_language`, `theme_mode`, `theme_preset`, `is_authenticated`, `display_mode`, `home_campus`, `timetable_courses_bucket`, `pinned_apps_count`
- **Custom metrics (10)**: `engaged_seconds`, `max_scroll_percent`, `results_count`, `active_filter_count`, `course_count`, `latency_ms`, `tools_used`, `message_length`, `response_length`, `metric_value`

## Modules (`apps/web/src/lib/analytics/`)

- `config.ts`: Measurement ID, Consent Mode v2 defaults, debug mode detection.
- `sanitize.ts`: GA4 schema & length enforcement, PII/secret scrubbing, SHA-256 `hashUserId`.
- `routeMetadata.ts`: Canonical `content_group`, `page_template`, `page_section`, and sanitized URL derivation for all routes (including `CourseDialog` virtual routes).
- `schema.ts`: Strongly-typed `AnalyticsEventMap` (GA4 Recommended Events + bounded snake_case custom domain events) and `AnalyticsUserProperties`.
- `taxonomy.ts`: Universal `feature_bucket` & `interaction_type` classifiers plus `GA4_CUSTOM_DEFINITIONS` manifest.
- `core.ts`: `bootstrapAnalytics`, `setAnalyticsConsent`, `setAnalyticsRouteContext`, `setAnalyticsUserId`, `setAnalyticsUserProperties`, `trackPageView`, `trackEvent`.
- `observers.ts`: Passive global observers for outbound link clicks, file downloads, SPA scroll depth (25/50/75/90%), active visible dwell time (`page_engagement`), Core Web Vitals (`LCP`, `INP`, `CLS`, `FCP`, `TTFB`), online/offline transitions, and sanitized uncaught exceptions.

## Verification

1. Open the app with `?ga_debug=1` (or set `localStorage.setItem("ga_debug", "1")`) and open **GA4 Admin → DebugView**.
2. Verify `consent`, `config` (`send_page_view: false`), `set` (`user_properties` and hashed `user_id` when signed in), and explicit `page_view` / domain events with `feature_bucket`, `interaction_type`, and `page_template`.
3. Toggle **Settings → Privacy → Analytics** off and confirm `consent` updates to `analytics_storage: "denied"`, `user_id` resets to `null`, and subsequent interactions emit no GA4 events.
