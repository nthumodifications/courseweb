import { Hono } from "hono";
import oidc from "./oidc";
import { logger } from "./utils/requestLogger";
import api from "./api";
import { getVapidConfig } from "./config/push";
import { startPushNotifier } from "./push/notifier";
import { startClassReminders } from "./push/reminders";
import { securityHeaders } from "./middleware/securityHeaders";

if (process.env["PUSH_NOTIFIER_ENABLED"] === "true" && getVapidConfig()) {
  startPushNotifier();
  startClassReminders();
}

export const app = new Hono()
  .use(securityHeaders())
  .use(logger())
  .get("/", async (c) => {
    return c.text("Hello, world!");
  })
  .route("/", oidc)
  .route("/api", api);

export default {
  fetch: app.fetch,
  port: 5002,
};
