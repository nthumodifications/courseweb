import type { ContentGroup, RouteAnalyticsMetadata } from "./routeMetadata";
import type { AnalyticsEventMap, AnalyticsEventName } from "./schema";

/**
 * Canonical top-level product pillars ("buckets") attached to EVERY GA4 event.
 *
 * Designed as a stable, finite, low-cardinality enum (~12 values) so an AI
 * analytics agent querying GA4 Data API or BigQuery can slice all activity,
 * retention, engagement, and friction across product areas without brittle
 * per-event-name mapping logic.
 */
export const FEATURE_BUCKETS = [
  "courses",
  "timetable",
  "today_calendar",
  "bus",
  "campus_map_venues",
  "campus_life",
  "ai_chat",
  "student_tools",
  "navigation_shell",
  "settings_account",
  "community_sharing",
  "platform_health",
] as const;

export type FeatureBucket = (typeof FEATURE_BUCKETS)[number];

/**
 * Canonical behavioral intent buckets attached to EVERY GA4 event.
 * Lets an AI agent compare passive viewing vs active creation, search/filter,
 * sharing, navigation, and errors/performance across every feature bucket.
 */
export const INTERACTION_TYPES = [
  "view",
  "search_filter",
  "create_modify",
  "navigate_select",
  "share_export",
  "error_perf",
] as const;

export type InteractionType = (typeof INTERACTION_TYPES)[number];

const CONTENT_GROUP_TO_BUCKET: Record<ContentGroup, FeatureBucket> = {
  courses: "courses",
  timetable: "timetable",
  today_calendar: "today_calendar",
  bus: "bus",
  campus_map_venues: "campus_map_venues",
  campus_life: "campus_life",
  ai_chat: "ai_chat",
  student_tools: "student_tools",
  settings: "settings_account",
  apps: "navigation_shell",
  about_support: "navigation_shell",
  admin: "settings_account",
  auth: "settings_account",
  other: "navigation_shell",
};

const SEARCH_SCOPE_TO_BUCKET: Record<
  AnalyticsEventMap["search"]["search_scope"],
  FeatureBucket
> = {
  courses: "courses",
  modules: "courses",
  course_changes: "courses",
  campus_map: "campus_map_venues",
  venues: "campus_map_venues",
  bus: "bus",
  youbike: "campus_life",
  shops: "campus_life",
  announcements: "campus_life",
  directory: "campus_life",
  settings: "settings_account",
  command_palette: "navigation_shell",
  planner_templates: "student_tools",
};

const VIEW_ITEM_CATEGORY_TO_BUCKET: Record<
  AnalyticsEventMap["view_item"]["item_category"],
  FeatureBucket
> = {
  course: "courses",
  course_module: "courses",
  instructor: "courses",
  bus_route: "bus",
  bus_line: "bus",
  venue: "campus_map_venues",
  building: "campus_map_venues",
  shop: "campus_life",
  shared_timetable: "community_sharing",
  timetable_group: "community_sharing",
  planner_template: "student_tools",
};

const STATIC_EVENT_BUCKET: Partial<Record<AnalyticsEventName, FeatureBucket>> =
  {
    app_launch: "navigation_shell",
    app_pin_toggle: "navigation_shell",
    navigation_select: "navigation_shell",
    command_palette_action: "navigation_shell",
    banner_interaction: "navigation_shell",
    language_change: "settings_account",
    select_content: "navigation_shell",

    course_filter_change: "courses",
    course_view_mode_change: "courses",
    course_favourite_toggle: "courses",
    course_detail_interaction: "courses",
    course_review_action: "courses",

    timetable_course_change: "timetable",
    timetable_custom_item: "timetable",
    timetable_semester_change: "timetable",
    timetable_view_change: "timetable",
    timetable_customize: "timetable",
    timetable_export: "timetable",
    timetable_community_action: "community_sharing",

    widget_interaction: "today_calendar",
    calendar_action: "today_calendar",

    bus_interaction: "bus",
    campus_map_interaction: "campus_map_venues",
    campus_service_interaction: "campus_life",

    ai_chat_action: "ai_chat",

    planner_action: "student_tools",
    student_tool_action: "student_tools",

    auth_action: "settings_account",
    login: "settings_account",
    setting_change: "settings_account",

    share: "community_sharing",
    form_interaction: "navigation_shell",

    exception: "platform_health",
    web_vital: "platform_health",
    pwa_lifecycle: "platform_health",
    file_download: "platform_health",
    click: "platform_health",
  };

const EVENT_INTERACTION_TYPE: Record<AnalyticsEventName, InteractionType> = {
  page_view: "view",
  view_item: "view",
  scroll: "view",
  page_engagement: "view",

  search: "search_filter",
  course_filter_change: "search_filter",
  course_view_mode_change: "search_filter",

  timetable_course_change: "create_modify",
  timetable_custom_item: "create_modify",
  timetable_customize: "create_modify",
  course_favourite_toggle: "create_modify",
  course_review_action: "create_modify",
  calendar_action: "create_modify",
  planner_action: "create_modify",
  setting_change: "create_modify",
  form_interaction: "create_modify",
  app_pin_toggle: "create_modify",

  app_launch: "navigate_select",
  navigation_select: "navigate_select",
  command_palette_action: "navigate_select",
  select_content: "navigate_select",
  banner_interaction: "navigate_select",
  language_change: "navigate_select",
  timetable_semester_change: "navigate_select",
  timetable_view_change: "navigate_select",
  widget_interaction: "navigate_select",
  bus_interaction: "navigate_select",
  campus_map_interaction: "navigate_select",
  campus_service_interaction: "navigate_select",
  course_detail_interaction: "navigate_select",
  ai_chat_action: "navigate_select",
  student_tool_action: "navigate_select",
  auth_action: "navigate_select",
  login: "navigate_select",
  click: "navigate_select",

  share: "share_export",
  timetable_export: "share_export",
  timetable_community_action: "share_export",
  file_download: "share_export",

  exception: "error_perf",
  web_vital: "error_perf",
  pwa_lifecycle: "error_perf",
};

export const contentGroupToFeatureBucket = (
  contentGroup: ContentGroup | undefined,
): FeatureBucket =>
  (contentGroup && CONTENT_GROUP_TO_BUCKET[contentGroup]) || "navigation_shell";

export const resolveFeatureBucket = <K extends AnalyticsEventName>(
  eventName: K,
  params: AnalyticsEventMap[K],
  currentRoute?: RouteAnalyticsMetadata | null,
): FeatureBucket => {
  const raw = params as Record<string, unknown>;

  if (
    eventName === "page_view" ||
    eventName === "scroll" ||
    eventName === "page_engagement"
  ) {
    return contentGroupToFeatureBucket(
      (raw.content_group as ContentGroup | undefined) ??
        currentRoute?.content_group,
    );
  }

  if (eventName === "search") {
    const scope = raw.search_scope as
      | AnalyticsEventMap["search"]["search_scope"]
      | undefined;
    if (scope && scope in SEARCH_SCOPE_TO_BUCKET) {
      return SEARCH_SCOPE_TO_BUCKET[scope];
    }
  }

  if (eventName === "view_item") {
    const category = raw.item_category as
      | AnalyticsEventMap["view_item"]["item_category"]
      | undefined;
    if (category && category in VIEW_ITEM_CATEGORY_TO_BUCKET) {
      return VIEW_ITEM_CATEGORY_TO_BUCKET[category];
    }
  }

  return (
    STATIC_EVENT_BUCKET[eventName] ??
    contentGroupToFeatureBucket(currentRoute?.content_group)
  );
};

export const resolveInteractionType = <K extends AnalyticsEventName>(
  eventName: K,
  params: AnalyticsEventMap[K],
): InteractionType => {
  if (eventName === "ai_chat_action") {
    const action = (params as AnalyticsEventMap["ai_chat_action"]).action;
    if (action === "error") return "error_perf";
    if (action === "message_sent" || action === "settings_save") {
      return "create_modify";
    }
  }
  return EVENT_INTERACTION_TYPE[eventName];
};

/**
 * Curated manifest of GA4 Custom Dimensions & Custom Metrics to register in
 * GA4 Admin (well within GA4 standard free-tier limits: 50 event dimensions,
 * 25 user dimensions, 50 metrics). Used both as documentation and as a schema
 * contract for downstream AI agents querying the GA4 Data API / BigQuery.
 */
export const GA4_CUSTOM_DEFINITIONS = {
  eventScopedDimensions: [
    "feature_bucket",
    "interaction_type",
    "page_template",
    "page_section",
    "action",
    "search_scope",
    "has_results",
    "semester",
    "filter_type",
    "service",
    "app_id",
    "launch_source",
    "nav_surface",
    "export_format",
    "view_type",
    "view_mode",
    "open_mode",
    "setting_category",
    "setting_name",
    "error_type",
    "error_code",
    "metric_name",
    "metric_rating",
    "is_dialog",
    "detail",
  ],
  userScopedDimensions: [
    "app_language",
    "theme_mode",
    "theme_preset",
    "is_authenticated",
    "display_mode",
    "home_campus",
    "timetable_courses_bucket",
    "pinned_apps_count",
  ],
  eventScopedMetrics: [
    "engaged_seconds",
    "max_scroll_percent",
    "results_count",
    "active_filter_count",
    "course_count",
    "latency_ms",
    "tools_used",
    "message_length",
    "response_length",
    "metric_value",
  ],
} as const;
