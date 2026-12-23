import { test, expect } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import {
  config,
  encrypt,
  decrypt,
  oauth,
  scopes,
  type Store,
  type Http,
} from "./oauth";
import { google, writeSchema, truncate, windowSchema } from "./events";
import { googleApp } from "./index";
import type { GoogleCalendarConnection } from "@prisma/client";
const key = randomBytes(32);
const settings = {
  key,
  client_id: "test",
  client_secret: "test",
  redirect_uri: "https://example.test/callback",
};
const json = (value: unknown, status = 200) => Response.json(value, { status });
const row = {
  userId: "a",
  encryptedToken: encrypt(key, "a", "secret"),
  status: "connected",
  updatedAt: new Date(),
} as GoogleCalendarConnection;
test("randomized authenticated encryption is user-bound and tamper evident", () => {
  const value = row.encryptedToken;
  expect(decrypt(key, "a", value)).toBe("secret");
  expect(encrypt(key, "a", "secret")).not.toBe(value);
  expect(() => decrypt(key, "b", value)).toThrow();
  const bytes = Buffer.from(value.slice(3), "base64url");
  bytes[12] ^= 1;
  expect(() =>
    decrypt(key, "a", "v1." + bytes.toString("base64url")),
  ).toThrow();
});
test("missing credentials disable all routes except availability", async () => {
  expect(config({})).toBeUndefined();
  const app = googleApp(null as never);
  expect(await (await app.request("/status")).json()).toEqual({
    available: false,
  });
  for (const path of [
    "callback",
    "calendars",
    "connect",
    "window",
    "events",
    "connection",
  ])
    expect((await app.request("/" + path)).status).toBe(503);
});
test("cookie, PKCE, fixed redirect, single-use state and initiating account", async () => {
  let owner = "",
    challenge = "";
  const db = {
    upsert: async ({ create }: { create: GoogleCalendarConnection }) => {
      owner = create.userId;
      expect(decrypt(key, owner, create.encryptedToken)).toBe("refresh");
    },
  } as unknown as Store;
  const app = googleApp(
    settings,
    db,
    async (url, init) => {
      if (url.endsWith("userinfo")) return json({ email: "test@example.test" });
      const verifier = (init?.body as URLSearchParams).get("code_verifier")!;
      expect(createHash("sha256").update(verifier).digest("base64url")).toBe(
        challenge,
      );
      return json({
        scope: scopes.join(" "),
        refresh_token: "refresh",
        access_token: "short",
      });
    },
    async (c, next) => {
      c.set("user", { userId: "alice" });
      await next();
    },
    async () => true,
  );
  const response = await app.request("/connect", {
    method: "POST",
    headers: { Authorization: "Bearer mock" },
  });
  const cookie = response.headers.get("set-cookie")!;
  for (const flag of ["HttpOnly", "Secure", "SameSite=Lax", "Max-Age=600"])
    expect(cookie).toContain(flag);
  const params = new URL(((await response.json()) as { url: string }).url)
    .searchParams;
  challenge = params.get("code_challenge")!;
  expect(params.get("code_challenge_method")).toBe("S256");
  expect(params.get("include_granted_scopes")).toBe("false");
  const callback = async (value: string) =>
    (
      await app.request(
        "/callback?code=mock&state=" +
          params.get("state") +
          "&next=https://evil.invalid",
        { headers: { cookie: value } },
      )
    ).headers.get("location");
  expect(await callback("__Host-gcal=wrong")).toEndWith("=invalid");
  expect(await callback(cookie.split(";")[0])).toBe(
    "https://nthumods.com/zh/calendar?google=success",
  );
  expect(owner).toBe("alice");
  expect(await callback(cookie)).toEndWith("=invalid");
});
test("expiry, denial, missing refresh token and partial consent never create a connection", async () => {
  let clock = 0,
    scope = "openid email";
  const flow = oauth(
    settings,
    {} as Store,
    async () => json({ access_token: "short", scope }),
    () => clock,
  );
  const attempt = (advance = 0, code = "mock") => {
    const { url, browser } = flow.start("alice");
    clock += advance;
    return flow.finish(new URL(url).searchParams.get("state")!, browser, code);
  };
  expect(await attempt(600000)).toBe("invalid");
  expect(await attempt(0, "")).toBe("denied");
  expect(await attempt()).toBe("partial");
  scope = scopes.join(" ");
  expect(await attempt()).toBe("offline");
});
test("refresh is shared and invalid_grant marks only this connection", async () => {
  let calls = 0,
    updated;
  const db = {
    updateMany: async (data: unknown) => {
      updated = data;
    },
  } as unknown as Store;
  const flow = oauth(settings, db, async () => {
    calls++;
    return json({ access_token: "access", expires_in: 3600 });
  });
  await Promise.all([flow.access(row), flow.access(row), flow.access(row)]);
  expect(calls).toBe(1);
  const invalid = oauth(settings, db, async () =>
    json({ error: "invalid_grant" }, 400),
  );
  await expect(invalid.access(row)).rejects.toMatchObject({
    reason: "reconnect",
  });
  expect(updated).toEqual({
    where: { userId: "a", encryptedToken: row.encryptedToken },
    data: { status: "reconnect" },
  });
});
test("user ids in requests cannot reach another connection, failed revocation still disconnects", async () => {
  let deleted = false;
  const db = {
    findUnique: async ({ where }: { where: { userId: string } }) =>
      where.userId === "a" ? row : null,
    deleteMany: async () => {
      deleted = true;
    },
  } as unknown as Store;
  const app = googleApp(
    settings,
    db,
    async () => json({}, 500),
    async (c, next) => {
      c.set("user", { userId: c.req.header("X-User")! });
      await next();
    },
    async () => true,
  );
  const remove = (user: string) =>
    app.request("/connection?userId=a", {
      method: "DELETE",
      headers: { "X-User": user, Authorization: "Bearer mock" },
    });
  expect((await remove("b")).status).toBe(404);
  expect(deleted).toBe(false);
  expect(await (await remove("a")).json()).toEqual({ revoked: false });
  expect(deleted).toBe(true);
});
const master = {
  id: "series",
  etag: '"master"',
  start: { date: "2026-10-01" },
  end: { date: "2026-10-02" },
  recurrence: ["RRULE:FREQ=DAILY;COUNT=5"],
};
const occurrence = {
  id: "instance",
  etag: '"old"',
  start: { date: "2026-10-03" },
  originalStartTime: { date: "2026-10-03" },
  end: { date: "2026-10-04" },
  recurringEventId: "series",
};
const input = {
  calendarId: "a+b@test",
  id: "instance",
  etag: occurrence.etag,
  event: {
    summary: "Edit",
    description: "",
    location: "",
    allDay: true,
    start: "2026-10-02T16:00:00Z",
    end: "2026-10-03T15:59:59.999Z",
  },
};
function fixture(
  options: {
    guests?: boolean;
    conflict?: boolean;
    fail?: boolean;
    reader?: boolean;
  } = {},
) {
  const calls: {
    url: URL;
    method: string;
    match: string | null;
    body: typeof master;
  }[] = [];
  const http: Http = async (raw, init) => {
    const url = new URL(raw),
      path = url.pathname;
    if (path.includes("calendarList"))
      return json({ accessRole: options.reader ? "reader" : "owner" });
    if (path.endsWith("/instances"))
      return json({ items: [master, { start: { date: "2026-10-02" } }] });
    if (init?.method === "GET")
      return json(
        path.endsWith("/series")
          ? master
          : { ...occurrence, attendees: options.guests ? [{}] : [] },
      );
    const method = init!.method!;
    calls.push({
      url,
      method,
      match: new Headers(init?.headers).get("If-Match"),
      body: JSON.parse(String(init?.body ?? "null")),
    });
    if (options.conflict) return json({}, 412);
    if (method === "POST" && options.fail) return json({}, 500);
    return json({ ...master, etag: '"new"' });
  };
  const api = google("test", http);
  return {
    calls,
    run: (scope: string, method = "PATCH", notify = false) =>
      api.write(method, writeSchema.parse({ ...input, scope, notify })),
  };
}
test("writer and guest guards precede writes, 412 includes current event", async () => {
  for (const options of [{ guests: true }, { reader: true }]) {
    const f = fixture(options);
    await expect(f.run("this")).rejects.toThrow();
    expect(f.calls).toHaveLength(0);
  }
  const f = fixture({ conflict: true });
  await expect(f.run("this")).rejects.toMatchObject({
    status: 409,
    current: { id: "instance" },
  });
  expect(f.calls[0].match).toBe(occurrence.etag);
  expect(f.calls[0].url.pathname).toEndWith("/a%2Bb%40test/events/instance");
  expect(f.calls[0].url.searchParams.get("sendUpdates")).toBe("none");
  const confirmed = fixture({ guests: true });
  await confirmed.run("this", "DELETE", true);
  expect(confirmed.calls[0].url.searchParams.get("sendUpdates")).toBe("all");
});
test("all edits reanchor at the master, preserving exclusive all-day ends", async () => {
  const f = fixture();
  await f.run("all");
  expect(f.calls[0].body).toMatchObject({
    start: master.start,
    end: master.end,
  });
  expect(f.calls[0].match).toBe(master.etag);
});
test("following truncates before the original slot and carries remaining count", async () => {
  const f = fixture();
  await f.run("following");
  expect(f.calls[0].body.recurrence).toEqual([
    "RRULE:FREQ=DAILY;UNTIL=20261002",
  ]);
  expect(f.calls[1].body.recurrence).toEqual(["RRULE:FREQ=DAILY;COUNT=3"]);
  expect(f.calls[1].body.end).toEqual(occurrence.end);
  expect(
    truncate("RRULE:FREQ=WEEKLY;UNTIL=20261231T000000Z", {
      dateTime: "2026-10-03T08:00:00+08:00",
    }),
  ).toBe("RRULE:FREQ=WEEKLY;UNTIL=20261002T235959Z");
  const del = fixture();
  await del.run("following", "DELETE");
  expect(del.calls).toHaveLength(1);
});
test("failed insertion restores original rule using the post-truncation etag", async () => {
  const f = fixture({ fail: true });
  await expect(f.run("following")).rejects.toThrow();
  expect(f.calls[2].body.recurrence).toEqual(master.recurrence);
  expect(f.calls[2].match).toBe('"new"');
});
test("invalid ids and excessively wide windows are rejected", () => {
  for (const calendarId of ["..", "a/b", "a?b", ""])
    expect(writeSchema.safeParse({ ...input, calendarId }).success).toBe(false);
  expect(
    windowSchema.safeParse({
      ids: ["primary"],
      from: "2024-01-01T00:00:00Z",
      to: "2026-01-01T00:00:00Z",
    }).success,
  ).toBe(false);
});

test("a token from a third-party client never reaches Google routes", async () => {
  let queried = false;
  const db = {
    findUnique: async () => {
      queried = true;
      return row;
    },
  } as unknown as Store;
  const app = googleApp(
    settings,
    db,
    async () => json({}),
    async (c, next) => {
      c.set("user", { userId: "a" });
      await next();
    },
    async () => false,
  );
  for (const [path, method] of [
    ["status", "GET"],
    ["calendars", "GET"],
    ["window", "POST"],
    ["events", "DELETE"],
    ["connect", "POST"],
    ["connection", "DELETE"],
  ]) {
    const response = await app.request("/" + path, {
      method,
      headers: { Authorization: "Bearer mock" },
    });
    expect(response.status).toBe(403);
  }
  expect(queried).toBe(false);
});
test("holiday and birthday calendar ids are accepted and escaped", async () => {
  const id = "zh-tw.taiwan#holiday@group.v.calendar.google.com";
  const window = {
    ids: [id],
    from: "2026-12-20T00:00:00Z",
    to: "2026-12-27T00:00:00Z",
  };
  expect(windowSchema.safeParse(window).success).toBe(true);
  for (const bad of ["..", ".", "a b", "a\nb"])
    expect(windowSchema.safeParse({ ...window, ids: [bad] }).success).toBe(
      false,
    );
  let url = "";
  await google("token", async (value) => {
    url = value;
    return json({ items: [] });
  }).read(window);
  expect(new URL(url).pathname).toBe(
    "/calendar/v3/calendars/" + encodeURIComponent(id) + "/events",
  );
});

test("returns to the page language, and only to a known one", async () => {
  const app = googleApp(
    settings,
    {} as Store,
    async () => json({}),
    async (c, next) => {
      c.set("user", { userId: "a" });
      await next();
    },
    async () => true,
  );
  for (const [lang, expected] of [
    ["en", "en"],
    ["zh-cn", "zh-cn"],
    ["//evil.invalid", "zh"],
  ]) {
    const response = await app.request(
      "/connect?lang=" + encodeURIComponent(lang),
      { method: "POST", headers: { Authorization: "Bearer mock" } },
    );
    const { url } = (await response.json()) as { url: string };
    const state = new URL(url).searchParams.get("state")!;
    const back = await app.request(
      "/callback?error=access_denied&state=" + state,
      {
        headers: { cookie: response.headers.get("set-cookie")!.split(";")[0] },
      },
    );
    expect(back.headers.get("location")).toBe(
      `https://nthumods.com/${expected}/calendar?google=denied`,
    );
  }
  const forged = await app.request("/callback?state=..%2F..%2Fx.y");
  expect(forged.headers.get("location")).toBe(
    "https://nthumods.com/zh/calendar?google=invalid",
  );
});
