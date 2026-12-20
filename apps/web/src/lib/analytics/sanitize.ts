import { ANALYTICS_USER_ID_SALT } from "./config";

export const GA4_MAX_EVENT_NAME_LENGTH = 40;
export const GA4_MAX_PARAM_KEY_LENGTH = 40;
export const GA4_MAX_PARAM_VALUE_LENGTH = 100;
export const GA4_MAX_URL_VALUE_LENGTH = 1000;
export const GA4_MAX_REFERRER_LENGTH = 420;
export const GA4_MAX_CUSTOM_PARAMS = 25;

const VALID_GA4_NAME = /^[a-z][a-z0-9_]{0,39}$/;

const URL_LIKE_PARAMS = new Set([
  "page_location",
  "page_path",
  "link_url",
  "destination",
]);

const SENSITIVE_QUERY_KEYS = new Set([
  "code",
  "state",
  "session_state",
  "token",
  "access_token",
  "id_token",
  "refresh_token",
  "api_key",
  "apikey",
  "key",
  "password",
  "passwd",
  "pwd",
  "secret",
  "email",
  "auth",
  "authorization",
  "acixstore",
  "student_id",
  "studentid",
]);

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@(?:[A-Z0-9-]+\.)+[A-Z]{2,}/gi;
const JWT_PATTERN =
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g;
const SECRET_PREFIX_PATTERN =
  /\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{16,})\b/g;

export type GA4Primitive = string | number | boolean;
export type GA4ParamMap = Record<string, GA4Primitive>;

export const isValidEventName = (name: string): boolean =>
  VALID_GA4_NAME.test(name) && name.length <= GA4_MAX_EVENT_NAME_LENGTH;

export const redactSensitiveText = (value: string): string =>
  value
    .replace(EMAIL_PATTERN, "[redacted_email]")
    .replace(JWT_PATTERN, "[redacted_token]")
    .replace(SECRET_PREFIX_PATTERN, "[redacted_secret]");

export const sanitizeUrlString = (
  rawUrl: string,
  maxLength = GA4_MAX_URL_VALUE_LENGTH,
): string => {
  if (!rawUrl) return "";
  try {
    const base =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://nthumods.com";
    const parsed = new URL(rawUrl, base);
    const cleanedParams = new URLSearchParams();
    parsed.searchParams.forEach((val, key) => {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) return;
      cleanedParams.append(key, redactSensitiveText(val));
    });
    const search = cleanedParams.toString();
    const searchSuffix = search ? `?${search}` : "";
    const isAbsolute = /^https?:\/\//i.test(rawUrl);
    const hash = parsed.hash ? redactSensitiveText(parsed.hash) : "";
    const pathWithQuery = `${parsed.pathname}${searchSuffix}${hash}`;
    const result = isAbsolute
      ? `${parsed.origin}${pathWithQuery}`
      : pathWithQuery;
    return result.slice(0, maxLength);
  } catch {
    return redactSensitiveText(rawUrl).slice(0, maxLength);
  }
};

export const sanitizeParamValue = (
  key: string,
  value: unknown,
): GA4Primitive | undefined => {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (key === "page_referrer") {
      return sanitizeUrlString(trimmed, GA4_MAX_REFERRER_LENGTH);
    }
    if (URL_LIKE_PARAMS.has(key)) {
      return sanitizeUrlString(trimmed, GA4_MAX_URL_VALUE_LENGTH);
    }
    return redactSensitiveText(trimmed).slice(0, GA4_MAX_PARAM_VALUE_LENGTH);
  }
  return undefined;
};

export const sanitizeEventParams = (
  params: Record<string, unknown> | undefined,
): GA4ParamMap => {
  if (!params) return {};
  const result: GA4ParamMap = {};
  let count = 0;

  for (const [rawKey, rawValue] of Object.entries(params)) {
    if (count >= GA4_MAX_CUSTOM_PARAMS) break;
    const key = rawKey.slice(0, GA4_MAX_PARAM_KEY_LENGTH);
    if (!VALID_GA4_NAME.test(key)) continue;
    const sanitized = sanitizeParamValue(key, rawValue);
    if (sanitized === undefined) continue;
    result[key] = sanitized;
    count += 1;
  }

  return result;
};

/**
 * Produces a deterministic, non-reversible, domain-salted SHA-256 hex ID
 * (32 hex chars = 128 bits) for pseudonymous cross-device GA4 user_id tracking.
 * Never transmits raw OIDC subjects, emails, or student IDs.
 */
export const hashUserId = async (subject: string): Promise<string | null> => {
  const normalized = subject.trim();
  if (!normalized) return null;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;

  try {
    const data = new TextEncoder().encode(
      `${ANALYTICS_USER_ID_SALT}${normalized}`,
    );
    const digest = await subtle.digest("SHA-256", data);
    const bytes = new Uint8Array(digest).slice(0, 16);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
};

export const bucketCount = (
  count: number,
  buckets: readonly [number, string][] = [
    [0, "0"],
    [3, "1-3"],
    [6, "4-6"],
    [9, "7-9"],
  ],
  overflow = "10+",
): string => {
  if (!Number.isFinite(count) || count <= 0) return "0";
  for (const [max, label] of buckets) {
    if (count <= max) return label;
  }
  return overflow;
};
