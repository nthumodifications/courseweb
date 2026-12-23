import externalCalendar from "./external-calendar";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { cors } from "hono/cors";
import { allowedCorsOrigin } from "./cors-origins";
import { logger } from "./utils/request-logger";
import type { Ai, RateLimit } from "@cloudflare/workers-types";

import acaCalendar from "./aca-calendar";
import calendarProxy from "./calendar-proxy";
import timetableIcs from "./timetable-ics";
import weather from "./weather";
import course from "./course";
import venue from "./venue";
import shortlink from "./shortlink";
import issue from "./issue";
import headlessAis from "./headless-ais";
import planner from "./planner-replication";
import timetableShare from "./timetable-share";
import mcpServer from "./mcp-server";
import search from "./search";
import bus from "./bus";
import citybus from "./citybus";
import chat from "./chat";
import ai from "./ai";
import graduation from "./graduation";
import shortlinkRedirect from "./shortlink-redirect";
import sports from "./sports";
import recruit from "./recruit";
import dining from "./dining";
import youbike from "./youbike";
import { syncPeoOpeningTimes } from "./scheduled/peo-opening-times";
import { syncSelectionDates } from "./scheduled/selection-dates";
import { syncSemesterDates } from "./scheduled/semester-dates";
import { D1Database } from "@cloudflare/workers-types";
import type { ProviderName } from "./ai/llm";
import usage from "./usage";
import { syncUsageTick } from "./usage/collector";
import contributeGrades from "./contribute-grades";
import announcements from "./announcements";
import directory from "./directory";
import libraries from "./libraries";
import semesters from "./semesters";

export type Bindings = {
  DB: D1Database;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  CALENDAR_API_KEY?: string;
  GOOGLE_AI_API_KEY?: string;
  GROQ_API_KEY?: string;
  CEREBRAS_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  AI_PROVIDER_ORDER?: string;
  SELECTION_LLM_PROVIDER?: ProviderName;
  SELECTION_LLM_MODEL?: string;
  SEMESTER_LLM_PROVIDER?: ProviderName;
  SEMESTER_LLM_MODEL?: string;
  AI?: Ai;
  VENUE_RATE_LIMITER: RateLimit;
  EXTERNAL_CALENDAR_RATE_LIMITER?: RateLimit;
  AI_RATE_LIMITER?: RateLimit;
  MCP_RATE_LIMITER?: RateLimit;
  SEARCH_RATE_LIMITER?: RateLimit;
  SHORTLINK_RATE_LIMITER?: RateLimit;
  ISSUE_RATE_LIMITER?: RateLimit;
  CONTRIBUTE_RATE_LIMITER?: RateLimit;
  SHARE_LOOKUP_RATE_LIMITER?: RateLimit;
  TDX_CLIENT_ID?: string;
  TDX_CLIENT_SECRET?: string;
};

export const app = new Hono<{ Bindings: Bindings }>()
  // Baseline browser protections on every response: no MIME sniffing, no
  // cross-site framing, HTTPS only. This is a public API that other origins
  // are meant to load, so the resource policy is opened up rather than left at
  // the middleware's same-origin default.
  .use(secureHeaders({ crossOriginResourcePolicy: "cross-origin" }))
  .use(
    cors({
      origin: (origin) =>
        process.env.NODE_ENV === "production"
          ? allowedCorsOrigin(origin)
          : origin || "*",
      // The search text tier versions its IndexedDB cache by ETag, which a
      // cross-origin fetch cannot read unless it is exposed.
      exposeHeaders: ["ETag"],
      // Course search revalidates its saved data with If-None-Match.
      allowHeaders: [
        "Content-Type",
        "Authorization",
        "X-Gemini-Api-Key",
        "If-None-Match",
      ],
    }),
  )
  // .use(csrf({ origin: process.env.NODE_ENV === "production" ? 'nthumods.com': 'localhost' }))
  .use(logger())
  .get("/", (c) => {
    return c.text("I AM NTHUMODS UWU");
  })
  .route("/acacalendar", acaCalendar)
  .route("/calendar", calendarProxy)
  .route("/calendar", externalCalendar)
  .route("/timetable", timetableIcs)
  .route("/weather", weather)
  .route("/course", course)
  .route("/venue", venue)
  .route("/shortlink", shortlink)
  .route("/ccxp", headlessAis)
  .route("/issue", issue)
  .route("/planner", planner)
  .route("/timetable-share", timetableShare)
  .route("/mcp", mcpServer)
  .route("/search", search)
  .route("/bus", bus)
  .route("/citybus", citybus)
  .route("/chat", chat)
  .route("/ai", ai)
  .route("/graduation", graduation)
  .route("/l", shortlinkRedirect)
  .route("/sports", sports)
  .route("/recruit", recruit)
  .route("/dining", dining)
  .route("/youbike", youbike)
  .route("/announcements", announcements)
  .route("/directory", directory)
  .route("/libraries", libraries)
  .route("/semesters", semesters)
  .route("/usage", usage)
  .route("/contribute", contributeGrades);

export default {
  fetch: app.fetch.bind(app),
  async scheduled(event: ScheduledEvent, env: Bindings, ctx: ExecutionContext) {
    if (event.cron === "0 2 * * 1") {
      ctx.waitUntil(syncPeoOpeningTimes(env));
    }
    if (event.cron === "0 2 * * *") {
      // Selection dates and semester dates share the existing daily calendar
      // refresh. Each task keeps its previous D1 rows when a refresh fails.
      ctx.waitUntil(
        Promise.all([syncSelectionDates(env), syncSemesterDates(env)]),
      );
    } else if (event.cron === "*/10 * * * *") {
      ctx.waitUntil(syncUsageTick(env));
    } else if (event.cron !== "0 2 * * 1") {
      console.warn(`Ignoring unknown scheduled event: ${event.cron}`);
    }
  },
};
