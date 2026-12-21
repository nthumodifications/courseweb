import type { ContentGroup } from "./routeMetadata";

/**
 * GA4 User Properties set via gtag('set', 'user_properties', ...).
 * Kept low-cardinality and strictly non-PII.
 */
export interface AnalyticsUserProperties {
  app_language?: "zh" | "en" | "zh-cn";
  theme_mode?: "dark" | "light";
  theme_preset?: string;
  is_authenticated?: boolean;
  display_mode?: "pwa_standalone" | "browser";
  home_campus?: "none" | "main" | "nanda";
  timetable_courses_bucket?: string;
  pinned_apps_count?: number;
}

/**
 * Formal GA4 Event Taxonomy.
 *
 * Uses official GA4 Recommended Events wherever Google defines one
 * (page_view, search, view_item, select_content, share, login, exception,
 * file_download, click, scroll) plus bounded, low-cardinality snake_case
 * custom domain events with flat primitive parameters.
 */
export interface AnalyticsEventMap {
  // --- GA4 Recommended Events ---
  page_view: {
    page_title: string;
    page_location: string;
    page_path: string;
    page_referrer?: string;
    content_group: ContentGroup;
    page_template: string;
    page_section: string;
    app_language: string;
    is_dialog: boolean;
  };
  search: {
    search_term: string;
    search_scope:
      | "courses"
      | "modules"
      | "course_changes"
      | "campus_map"
      | "venues"
      | "bus"
      | "youbike"
      | "shops"
      | "announcements"
      | "directory"
      | "settings"
      | "command_palette"
      | "planner_templates";
    results_count?: number;
    has_results?: boolean;
    semester?: string;
    search_engine?: "local" | "api" | "algolia" | "client";
    active_filter_count?: number;
  };
  view_item: {
    item_id: string;
    item_name?: string;
    item_category:
      | "course"
      | "course_module"
      | "instructor"
      | "bus_route"
      | "bus_line"
      | "venue"
      | "building"
      | "shop"
      | "shared_timetable"
      | "timetable_group"
      | "planner_template";
    item_category2?: string;
    open_mode?: "page" | "dialog" | "drawer" | "panel";
    semester?: string;
  };
  select_content: {
    content_type:
      | "course"
      | "course_module"
      | "instructor"
      | "app"
      | "widget"
      | "banner"
      | "suggestion"
      | "announcement"
      | "bus_stop"
      | "venue"
      | "shop"
      | "review"
      | "shortcut"
      | "nav_item";
    item_id: string;
    source?: string;
    position?: number;
  };
  share: {
    method:
      | "copy_link"
      | "web_share"
      | "qr_code"
      | "group_code"
      | "ical_url"
      | "community_publish";
    content_type:
      | "course"
      | "timetable"
      | "timetable_group"
      | "calendar"
      | "planner_template";
    item_id?: string;
  };
  login: {
    method: "oidc";
  };
  exception: {
    description: string;
    fatal: boolean;
    error_type?: string;
    error_source?:
      | "window_error"
      | "unhandled_rejection"
      | "error_boundary"
      | "api"
      | "chunk";
  };
  file_download: {
    file_extension: string;
    file_name: string;
    link_url?: string;
    content_type?: string;
  };
  click: {
    link_domain: string;
    link_url: string;
    outbound: true;
    link_section?: string;
  };
  scroll: {
    percent_scrolled: 25 | 50 | 75 | 90;
    page_template: string;
    content_group: ContentGroup;
  };

  // --- Navigation & Shell ---
  app_launch: {
    app_id: string;
    launch_source:
      | "apps_page"
      | "sidebar"
      | "bottom_nav"
      | "command_palette"
      | "pinned_widget"
      | "other";
    is_external: boolean;
  };
  app_pin_toggle: {
    app_id: string;
    pinned: boolean;
    source?: "apps_page" | "sidebar" | "settings";
  };
  navigation_select: {
    nav_surface:
      | "sidebar"
      | "bottom_nav"
      | "header"
      | "command_palette"
      | "footer"
      | "quick_nav";
    destination: string;
    item_id?: string;
  };
  command_palette_action: {
    action:
      | "open"
      | "close"
      | "navigate"
      | "app_launch"
      | "theme_change"
      | "dark_mode_toggle"
      | "zen_mode_toggle";
    target?: string;
  };
  banner_interaction: {
    banner_type:
      | "announcement"
      | "course_selection"
      | "new_semester"
      | "review_prompt"
      | "sponsor"
      | "whats_new";
    action: "view" | "click" | "dismiss";
    item_id?: string;
  };
  language_change: {
    from_language: string;
    to_language: string;
    source?: "settings" | "header" | "sidebar" | "other";
  };

  // --- Course Discovery & Details ---
  course_filter_change: {
    filter_type: string;
    filter_value?: string;
    action: "apply" | "remove" | "clear" | "reset_all";
    active_filter_count?: number;
    semester?: string;
    search_scope?: "courses" | "modules" | "course_changes";
  };
  course_view_mode_change: {
    view_mode: string;
    sort_by?: string;
    search_scope: "courses" | "modules" | "course_changes";
  };
  course_favourite_toggle: {
    course_id: string;
    action: "add" | "remove";
    semester?: string;
  };
  course_detail_interaction: {
    course_id: string;
    action:
      | "section_jump"
      | "syllabus_preview"
      | "syllabus_download"
      | "prereq_graph_open"
      | "prereq_node_click"
      | "grade_stats_view"
      | "open_new_tab"
      | "copy_course_id";
    detail?: string;
  };
  course_review_action: {
    action:
      | "open_form"
      | "submit"
      | "edit"
      | "delete"
      | "vote_helpful"
      | "report"
      | "filter"
      | "sort";
    course_id?: string;
    rating?: number;
    has_comment?: boolean;
    detail?: string;
  };

  // --- Timetable & Schedule ---
  timetable_course_change: {
    action: "add" | "remove" | "clear" | "restore" | "hide" | "show";
    course_id?: string;
    course_count?: number;
    semester: string;
    department?: string;
    source?: string;
  };
  timetable_custom_item: {
    action: "add" | "update" | "delete";
    semester: string;
  };
  timetable_semester_change: {
    from_semester: string;
    to_semester: string;
    surface: "timetable" | "courses" | "today" | "grades";
  };
  timetable_view_change: {
    view_type: string;
    display_mode?: string;
  };
  timetable_customize: {
    setting_name: string;
    setting_value: string;
  };
  timetable_export: {
    export_format: "png" | "ics" | "ical_subscribe" | "link" | "sync";
    course_count?: number;
    semester?: string;
  };
  timetable_community_action: {
    action:
      | "filter"
      | "view"
      | "clone"
      | "group_create"
      | "group_join"
      | "group_copy_code"
      | "share_create"
      | "share_delete";
    detail?: string;
  };

  // --- Today & Calendar ---
  widget_interaction: {
    widget_id: string;
    action: "click" | "toggle" | "reorder" | "configure" | "reset";
    detail?: string;
  };
  calendar_action: {
    action:
      | "view_change"
      | "date_navigate"
      | "event_create"
      | "event_update"
      | "event_delete"
      | "academic_toggle"
      | "timetable_sync"
      | "new_calendar_toggle";
    detail?: string;
  };

  // --- Campus Services & Map ---
  bus_interaction: {
    action:
      | "tab_switch"
      | "route_select"
      | "line_select"
      | "direction_switch"
      | "stop_select"
      | "pin_toggle"
      | "home_campus_set"
      | "map_toggle"
      | "schedule_refresh";
    bus_system?: "campus" | "city";
    route_id?: string;
    detail?: string;
  };
  campus_map_interaction: {
    action:
      | "building_select"
      | "search_select"
      | "camera_reset"
      | "legend_toggle"
      | "place_click"
      | "venue_select"
      | "mode_switch";
    building_id?: string;
    detail?: string;
  };
  campus_service_interaction: {
    service:
      | "sports_venues"
      | "laundry"
      | "youbike"
      | "library"
      | "shops"
      | "announcements"
      | "directory";
    action:
      | "filter"
      | "select"
      | "refresh"
      | "tab_switch"
      | "campus_switch"
      | "open_detail"
      | "copy_contact"
      | "call_contact";
    target?: string;
    detail?: string;
  };

  // --- AI Course Assistant ---
  ai_chat_action: {
    action:
      | "open"
      | "close"
      | "message_sent"
      | "response_received"
      | "cancelled"
      | "error"
      | "retry"
      | "clear"
      | "suggestion_click"
      | "settings_open"
      | "settings_save"
      | "api_key_test"
      | "course_click";
    surface?: "fab" | "page" | "settings";
    message_length?: number;
    response_length?: number;
    latency_ms?: number;
    tools_used?: number;
    tool_names?: string;
    has_context?: boolean;
    error_code?: string;
    key_mode?: "custom_key" | "default_key";
    result?: string;
  };

  // --- Graduation Planner & Student Tools ---
  planner_action: {
    action:
      | "view_switch"
      | "setup_step"
      | "setup_complete"
      | "tour_complete"
      | "tour_skip"
      | "course_add"
      | "course_remove"
      | "course_move"
      | "folder_create"
      | "folder_delete"
      | "semester_create"
      | "semester_delete"
      | "template_open"
      | "template_apply"
      | "template_publish"
      | "export";
    view_mode?: string;
    template_id?: string;
    department?: string;
    mode?: string;
    detail?: string;
  };
  student_tool_action: {
    tool: "grades" | "student_id" | "parcel";
    action: string;
    detail?: string;
  };

  // --- Auth, Settings, Forms, PWA & Performance ---
  auth_action: {
    action: "login_start" | "login_success" | "login_error" | "logout";
    method: "oidc";
  };
  setting_change: {
    setting_category:
      | "appearance"
      | "display"
      | "calendar"
      | "timetable"
      | "ai"
      | "notifications"
      | "privacy"
      | "navigation"
      | "widgets"
      | "advanced";
    setting_name: string;
    setting_value: string | boolean | number;
  };
  form_interaction: {
    form_name:
      | "issue_report"
      | "recruitment"
      | "course_stats_contribute"
      | "course_date_contribute"
      | "course_short_name";
    action: "open" | "submit" | "error";
    detail?: string;
  };
  pwa_lifecycle: {
    action:
      | "hint_shown"
      | "hint_dismissed"
      | "prompt_error"
      | "prompt_available"
      | "prompt_click"
      | "prompt_accepted"
      | "prompt_dismissed"
      | "installed"
      | "instructions_open"
      | "offline"
      | "online";
    platform?: string;
  };
  page_engagement: {
    page_template: string;
    content_group: ContentGroup;
    engaged_seconds: number;
    max_scroll_percent: number;
  };
  web_vital: {
    metric_name: "LCP" | "INP" | "CLS" | "FCP" | "TTFB";
    metric_value: number;
    metric_rating: "good" | "needs_improvement" | "poor";
    page_template: string;
  };
}

export type AnalyticsEventName = keyof AnalyticsEventMap;
