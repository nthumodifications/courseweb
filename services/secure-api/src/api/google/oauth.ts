import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import type { GoogleCalendarConnection } from "@prisma/client";
import prisma from "../../client";

export type Store = typeof prisma.googleCalendarConnection;
export type Http = (url: string, init?: RequestInit) => Promise<Response>;
export const scopes = [
  "openid",
  "email",
  ...["calendar.events", "calendar.calendarlist.readonly"].map(
    (s) => "https://www.googleapis.com/auth/" + s,
  ),
];
export function config(env: Record<string, string | undefined> = process.env) {
  const {
    GOOGLE_CALENDAR_CLIENT_ID: client_id,
    GOOGLE_CALENDAR_CLIENT_SECRET: client_secret,
    GOOGLE_CALENDAR_REDIRECT_URI: redirect_uri,
    GOOGLE_CALENDAR_TOKEN_KEY: key,
  } = env;
  if (
    client_id &&
    client_secret &&
    redirect_uri &&
    key &&
    /^[A-Za-z0-9+/]{43}=$/.test(key)
  )
    return {
      client_id,
      client_secret,
      redirect_uri,
      key: Buffer.from(key, "base64"),
    };
}
export function encrypt(key: Buffer, user: string, token: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(user));
  return (
    "v1." +
    Buffer.concat([
      iv,
      cipher.update(token),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString("base64url")
  );
}
export function decrypt(key: Buffer, user: string, value: string) {
  if (!value.startsWith("v1.")) throw Error();
  const bytes = Buffer.from(value.slice(3), "base64url");
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(user));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([
    cipher.update(bytes.subarray(12, -16)),
    cipher.final(),
  ]).toString();
}
const random = () => randomBytes(32).toString("base64url");
export class Failure extends Error {
  constructor(
    public status: number,
    public reason: string,
    public current?: unknown,
  ) {
    super(reason);
  }
}
export function oauth(
  settings: NonNullable<ReturnType<typeof config>>,
  db: Store,
  http: Http,
  now = Date.now,
) {
  const { key, client_id, client_secret, redirect_uri } = settings;
  const pending = new Map<
    string,
    { user: string; browser: string; verifier: string; expires: number }
  >();
  const cache = new Map<string, { expires: number; token: Promise<string> }>();
  function clear(user: string) {
    for (const [id, item] of pending)
      if (item.user === user || item.expires <= now()) pending.delete(id);
  }
  function start(user: string, lang = "zh") {
    clear(user);
    // The page language to return to; read back through an allowlist.
    const state = lang + "." + random(),
      browser = random(),
      verifier = random();
    pending.set(state, { user, browser, verifier, expires: now() + 600000 });
    setTimeout(() => pending.delete(state), 600000).unref();
    const query = new URLSearchParams({
      client_id,
      redirect_uri,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "false",
      scope: scopes.join(" "),
      state,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    return {
      browser,
      url: "https://accounts.google.com/o/oauth2/v2/auth?" + query,
    };
  }
  async function exchange(fields: Record<string, string>) {
    const response = await http("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({ client_id, client_secret, ...fields }),
    });
    const data = (await response.json()) as {
      error?: string;
      scope?: string;
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };
    if (!response.ok || !data.access_token)
      throw new Failure(
        502,
        data.error === "invalid_grant" ? "invalid_grant" : "exchange",
      );
    return data;
  }
  async function finish(state: string, browser?: string, code?: string) {
    const item = pending.get(state);
    if (!item || item.browser !== browser || item.expires <= now())
      return "invalid";
    pending.delete(state);
    if (!code) return "denied";
    const { user: userId, verifier: code_verifier } = item;
    const grant = await exchange({
      grant_type: "authorization_code",
      redirect_uri,
      code,
      code_verifier,
    });
    const granted = (grant.scope ?? "")
      .split(" ")
      .map((s) =>
        s === "https://www.googleapis.com/auth/userinfo.email" ? "email" : s,
      );
    if (!scopes.every((s) => granted.includes(s))) return "partial";
    if (!grant.refresh_token) return "offline";
    const info = await http("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: "Bearer " + grant.access_token },
    });
    const { email } = (await info.json()) as { email: string };
    if (!info.ok || !email) return "failed";
    const data = {
      email,
      encryptedToken: encrypt(key, userId, grant.refresh_token),
      scopes: granted,
      status: "connected",
    };
    await db.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return "success";
  }
  function access(row: GoogleCalendarConnection) {
    const { userId, encryptedToken } = row;
    const old = cache.get(encryptedToken);
    if (old && old.expires > now()) return old.token;
    const token = exchange({
      grant_type: "refresh_token",
      refresh_token: decrypt(key, userId, encryptedToken),
    })
      .then((grant) => {
        const ttl = Math.max(0, (grant.expires_in - 60) * 1000);
        cache.set(encryptedToken, { expires: now() + ttl, token });
        setTimeout(() => {
          if (cache.get(encryptedToken)?.token === token)
            cache.delete(encryptedToken);
        }, ttl).unref();
        return grant.access_token;
      })
      .catch(async (error) => {
        cache.delete(encryptedToken);
        if (error instanceof Failure && error.reason === "invalid_grant") {
          await db.updateMany({
            where: { userId, encryptedToken },
            data: { status: "reconnect" },
          });
          throw new Failure(401, "reconnect");
        }
        throw error;
      });
    cache.set(encryptedToken, { expires: Infinity, token });
    return token;
  }
  async function disconnect({
    userId,
    encryptedToken,
  }: GoogleCalendarConnection) {
    clear(userId);
    cache.delete(encryptedToken);
    let revoked = false;
    try {
      revoked = (
        await http("https://oauth2.googleapis.com/revoke", {
          method: "POST",
          body: new URLSearchParams({
            token: decrypt(key, userId, encryptedToken),
          }),
        })
      ).ok;
    } catch {
      /* local removal still applies */
    }
    await db.deleteMany({ where: { userId, encryptedToken } });
    return revoked;
  }
  /** Forget an access token Google rejected, so the next call refreshes it. */
  function forget({ encryptedToken }: GoogleCalendarConnection) {
    cache.delete(encryptedToken);
  }
  return { start, finish, access, disconnect, forget };
}
