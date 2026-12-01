import type { Location } from "react-router-dom";
import { isDialogLocation, pageViewPath } from "@/lib/pageViewTracking";
import { sanitizeUrlString } from "./sanitize";

export type ContentGroup =
  | "courses"
  | "timetable"
  | "today_calendar"
  | "bus"
  | "campus_map_venues"
  | "campus_life"
  | "ai_chat"
  | "student_tools"
  | "settings"
  | "apps"
  | "about_support"
  | "admin"
  | "auth"
  | "other";

export interface RouteAnalyticsMetadata {
  locale: "zh" | "en" | "zh-cn" | "none";
  page_template: string;
  content_group: ContentGroup;
  page_section: string;
  is_dialog: boolean;
  sanitized_path: string;
  sanitized_location: string;
}

interface RoutePatternRule {
  pattern: RegExp;
  template: string;
  content_group: ContentGroup;
  page_section: string;
}

const ROUTE_RULES: RoutePatternRule[] = [
  {
    pattern: /^\/today$/,
    template: "/today",
    content_group: "today_calendar",
    page_section: "today_dashboard",
  },
  {
    pattern: /^\/calendar$/,
    template: "/calendar",
    content_group: "today_calendar",
    page_section: "calendar",
  },

  {
    pattern: /^\/timetable$/,
    template: "/timetable",
    content_group: "timetable",
    page_section: "timetable_builder",
  },
  {
    pattern: /^\/timetable\/view$/,
    template: "/timetable/view",
    content_group: "timetable",
    page_section: "timetable_view",
  },
  {
    pattern: /^\/timetable\/community$/,
    template: "/timetable/community",
    content_group: "timetable",
    page_section: "timetable_community",
  },
  {
    pattern: /^\/timetable\/share\/[^/]+$/,
    template: "/timetable/share/:shareId",
    content_group: "timetable",
    page_section: "timetable_share",
  },
  {
    pattern: /^\/timetable\/group\/[^/]+$/,
    template: "/timetable/group/:code",
    content_group: "timetable",
    page_section: "timetable_group",
  },

  {
    pattern: /^\/courses$/,
    template: "/courses",
    content_group: "courses",
    page_section: "course_search",
  },
  {
    pattern: /^\/courses\/modules$/,
    template: "/courses/modules",
    content_group: "courses",
    page_section: "course_modules",
  },
  {
    pattern: /^\/courses\/changes$/,
    template: "/courses/changes",
    content_group: "courses",
    page_section: "course_changes",
  },
  {
    pattern: /^\/courses\/insights$/,
    template: "/courses/insights",
    content_group: "courses",
    page_section: "course_insights",
  },
  {
    pattern: /^\/courses\/module\/[^/]+$/,
    template: "/courses/module/:moduleKey",
    content_group: "courses",
    page_section: "course_module_detail",
  },
  {
    pattern: /^\/courses\/instructor\/[^/]+$/,
    template: "/courses/instructor/:name",
    content_group: "courses",
    page_section: "instructor_profile",
  },
  {
    pattern: /^\/courses\/[^/]+$/,
    template: "/courses/:courseId",
    content_group: "courses",
    page_section: "course_detail",
  },
  {
    pattern: /^\/reviews\/past$/,
    template: "/reviews/past",
    content_group: "courses",
    page_section: "past_reviews",
  },

  {
    pattern: /^\/bus$/,
    template: "/bus",
    content_group: "bus",
    page_section: "bus_home",
  },
  {
    pattern: /^\/bus\/[^/]+$/,
    template: "/bus/:route",
    content_group: "bus",
    page_section: "bus_route",
  },
  {
    pattern: /^\/bus\/[^/]+\/[^/]+$/,
    template: "/bus/:route/:line",
    content_group: "bus",
    page_section: "bus_line",
  },

  {
    pattern: /^\/map$/,
    template: "/map",
    content_group: "campus_map_venues",
    page_section: "campus_map_3d",
  },
  {
    pattern: /^\/venues$/,
    template: "/venues",
    content_group: "campus_map_venues",
    page_section: "venues_list",
  },
  {
    pattern: /^\/venues\/[^/]+$/,
    template: "/venues/:locationId",
    content_group: "campus_map_venues",
    page_section: "venue_detail",
  },

  {
    pattern: /^\/sports-venues$/,
    template: "/sports-venues",
    content_group: "campus_life",
    page_section: "sports_venues",
  },
  {
    pattern: /^\/laundry$/,
    template: "/laundry",
    content_group: "campus_life",
    page_section: "dorm_laundry",
  },
  {
    pattern: /^\/youbike$/,
    template: "/youbike",
    content_group: "campus_life",
    page_section: "youbike",
  },
  {
    pattern: /^\/library$/,
    template: "/library",
    content_group: "campus_life",
    page_section: "library_vacancy",
  },
  {
    pattern: /^\/shops$/,
    template: "/shops",
    content_group: "campus_life",
    page_section: "shops_dining",
  },
  {
    pattern: /^\/announcements$/,
    template: "/announcements",
    content_group: "campus_life",
    page_section: "announcements",
  },
  {
    pattern: /^\/directory$/,
    template: "/directory",
    content_group: "campus_life",
    page_section: "campus_directory",
  },

  {
    pattern: /^\/chat$/,
    template: "/chat",
    content_group: "ai_chat",
    page_section: "ai_assistant",
  },

  {
    pattern: /^\/student\/planner$/,
    template: "/student/planner",
    content_group: "student_tools",
    page_section: "graduation_planner",
  },
  {
    pattern: /^\/student\/grades$/,
    template: "/student/grades",
    content_group: "student_tools",
    page_section: "grades_gpa",
  },
  {
    pattern: /^\/student\/id$/,
    template: "/student/id",
    content_group: "student_tools",
    page_section: "student_id",
  },
  {
    pattern: /^\/student\/parcel$/,
    template: "/student/parcel",
    content_group: "student_tools",
    page_section: "parcel_tracker",
  },

  {
    pattern: /^\/apps$/,
    template: "/apps",
    content_group: "apps",
    page_section: "apps_directory",
  },
  {
    pattern: /^\/settings$/,
    template: "/settings",
    content_group: "settings",
    page_section: "settings",
  },

  {
    pattern: /^\/issues$/,
    template: "/issues",
    content_group: "about_support",
    page_section: "issue_report",
  },
  {
    pattern: /^\/contribute$/,
    template: "/contribute",
    content_group: "about_support",
    page_section: "contribute",
  },
  {
    pattern: /^\/team$/,
    template: "/team",
    content_group: "about_support",
    page_section: "team",
  },
  {
    pattern: /^\/recruit$/,
    template: "/recruit",
    content_group: "about_support",
    page_section: "recruitment",
  },
  {
    pattern: /^\/privacy-policy$/,
    template: "/privacy-policy",
    content_group: "about_support",
    page_section: "privacy_policy",
  },
  {
    pattern: /^\/changelog$/,
    template: "/changelog",
    content_group: "about_support",
    page_section: "changelog",
  },
  {
    pattern: /^\/proxy-login$/,
    template: "/proxy-login",
    content_group: "about_support",
    page_section: "proxy_login_info",
  },
  {
    pattern: /^\/next-steps$/,
    template: "/next-steps",
    content_group: "about_support",
    page_section: "next_steps",
  },
  {
    pattern: /^\/offline$/,
    template: "/offline",
    content_group: "other",
    page_section: "offline",
  },
  {
    pattern: /^\/design-system$/,
    template: "/design-system",
    content_group: "other",
    page_section: "design_system",
  },
  {
    pattern: /^\/waitlist$/,
    template: "/waitlist",
    content_group: "other",
    page_section: "waitlist",
  },

  {
    pattern: /^\/admin(?:\/.*)?$/,
    template: "/admin",
    content_group: "admin",
    page_section: "admin_center",
  },
  {
    pattern: /^\/auth\/callback$/,
    template: "/auth/callback",
    content_group: "auth",
    page_section: "auth_callback",
  },
  {
    pattern: /^\/api\/auth\/callback\/[^/]+$/,
    template: "/api/auth/callback/:provider",
    content_group: "auth",
    page_section: "oauth_callback",
  },
  {
    pattern: /^\/l\/[^/]+$/,
    template: "/l/:slug",
    content_group: "other",
    page_section: "shortlink_redirect",
  },
];

const LOCALE_PREFIX = /^\/(zh-cn|zh|en)(?=\/|$)/;

const stripTrailingSlash = (pathname: string): string => {
  if (!pathname || pathname === "/") return "/";
  let end = pathname.length;
  while (end > 1 && pathname.codePointAt(end - 1) === 47) {
    end -= 1;
  }
  return pathname.slice(0, end) || "/";
};

export const classifyPathname = (
  pathname: string,
): Omit<
  RouteAnalyticsMetadata,
  "is_dialog" | "sanitized_path" | "sanitized_location"
> => {
  const normalized = stripTrailingSlash(pathname);
  const localeMatch = LOCALE_PREFIX.exec(normalized);
  const locale =
    (localeMatch?.[1] as "zh" | "en" | "zh-cn" | undefined) ?? "none";
  const withoutLocale = localeMatch
    ? stripTrailingSlash(normalized.slice(localeMatch[0].length) || "/")
    : normalized;

  for (const rule of ROUTE_RULES) {
    if (rule.pattern.test(withoutLocale)) {
      return {
        locale,
        page_template: rule.template,
        content_group: rule.content_group,
        page_section: rule.page_section,
      };
    }
  }

  return {
    locale,
    page_template: withoutLocale === "/" ? "/" : "/not-found",
    content_group: "other",
    page_section: withoutLocale === "/" ? "root_redirect" : "not_found",
  };
};

export const resolveRouteMetadata = (
  location: Location,
): RouteAnalyticsMetadata => {
  const base = classifyPathname(location.pathname);
  const rawPath = pageViewPath(location);
  const sanitizedPath = sanitizeUrlString(rawPath);
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://nthumods.com";

  return {
    ...base,
    is_dialog: isDialogLocation(location),
    sanitized_path: sanitizedPath,
    sanitized_location: sanitizeUrlString(`${origin}${sanitizedPath}`),
  };
};
