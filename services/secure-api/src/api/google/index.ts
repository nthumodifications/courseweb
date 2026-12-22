import { Hono, type Context, type MiddlewareHandler } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { createUserRateLimiter } from "../../middleware/userRateLimit";
import prisma from "../../client";
import { config, oauth, Failure, type Http, type Store } from "./oauth";
import { google, windowSchema, writeSchema } from "./events";
type Env = { Variables: { user: { userId: string } } };
const cookie = "__Host-gcal";
const languages = ["zh", "en", "zh-cn"];
const transport: Http = (url, init) =>
  fetch(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
/** Google data is only ever served to NTHUMods' own app, not OIDC partners. */
const firstPartyOnly = async (c: Context) => {
  const { isFirstPartyRequest } = await import("../../middleware/requireAuth");
  return isFirstPartyRequest(c);
};
const authenticate: MiddlewareHandler<Env> = async (c, next) => {
  const { requireAuth } = await import("../../middleware/requireAuth");
  return (requireAuth(["calendar"]) as unknown as MiddlewareHandler<Env>)(
    c,
    next,
  );
};
export function googleApp(
  settings = config(),
  db: Store = prisma.googleCalendarConnection,
  http: Http = transport,
  auth = authenticate,
  firstParty: (c: Context) => Promise<boolean> = firstPartyOnly,
) {
  const app = new Hono<Env>();
  const flow = settings && oauth(settings, db, http);
  app.onError((e, c) =>
    e instanceof Failure
      ? c.json({ error: e.reason, current: e.current }, e.status as 400)
      : c.json({ error: "failed" }, 502),
  );
  app.use(async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (!flow)
      return c.req.path.endsWith("/status") && c.req.method === "GET"
        ? c.json({ available: false })
        : c.json({ error: "unavailable" }, 503);
    return next();
  });
  app.get("/callback", async (c) => {
    const { state, code, error } = c.req.query();
    const result = await flow!
      .finish(state ?? "", getCookie(c, cookie), error ? undefined : code)
      .catch(() => "failed");
    if (result !== "invalid")
      deleteCookie(c, cookie, { path: "/", secure: true });
    c.header("Referrer-Policy", "no-referrer");
    const lang = (state ?? "").split(".")[0];
    return c.redirect(
      `https://nthumods.com/${languages.includes(lang) ? lang : "zh"}/calendar?google=${result}`,
    );
  });
  app.use(
    auth,
    createUserRateLimiter().middleware,
    bodyLimit({ maxSize: 256 * 1024 }),
  );
  app.use(async (c, next) => {
    if (
      c.req.method !== "GET" &&
      !c.req.header("Authorization")?.startsWith("Bearer ")
    )
      return c.json({ error: "unauthorized" }, 401);
    if (!(await firstParty(c)))
      return c.json({ error: "first_party_only" }, 403);
    return next();
  });
  app.post("/connect", (c) => {
    const lang = c.req.query("lang") ?? "";
    const { url, browser } = flow!.start(
      c.get("user").userId,
      languages.includes(lang) ? lang : undefined,
    );
    setCookie(c, cookie, browser, {
      path: "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      maxAge: 600,
    });
    return c.json({ url });
  });
  app.all("*", async (c) => {
    const userId = c.get("user").userId;
    const row = await db.findUnique({ where: { userId } });
    const path = c.req.path.split("/").pop(),
      method = c.req.method;
    if (path === "status" && method === "GET")
      return c.json({
        available: true,
        status: row?.status ?? "disconnected",
        email: row?.email,
        version: row?.updatedAt,
      });
    if (!row) return c.json({ error: "disconnected" }, 404);
    if (path === "connection" && method === "DELETE")
      return c.json({ revoked: await flow!.disconnect(row) });
    if (row.status !== "connected") throw new Failure(401, "reconnect");
    const api = google(await flow!.access(row), async (url, init) => {
      const response = await http(url, init);
      if (response.status === 401) flow!.forget(row);
      return response;
    });
    if (path === "calendars" && method === "GET")
      return c.json(await api.calendars());
    const body = await c.req.json().catch(() => null);
    if (path === "window" && method === "POST") {
      const parsed = windowSchema.safeParse(body);
      if (parsed.success) return c.json(await api.read(parsed.data));
    }
    if (path === "events" && ["POST", "PATCH", "DELETE"].includes(method)) {
      const parsed = writeSchema.safeParse(body);
      if (parsed.success) return c.json(await api.write(method, parsed.data));
    }
    return c.json({ error: "invalid" }, 400);
  });
  return app;
}
