import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Pure helpers for SeekSmart's OAuth server: no database, so they are unit-tested
// in oauth.test.ts.

/** Prefixes let people and secret scanners tell the kinds apart. */
export const TOKEN_PREFIX = { access: "ssa_", code: "ssc_", refresh: "ssr_", secret: "sss_" } as const;

/** 256 random bits, so a plain SHA-256 is safe to store. */
export function generateToken(kind: keyof typeof TOKEN_PREFIX) {
  return TOKEN_PREFIX[kind] + randomBytes(32).toString("base64url");
}

export function generateId() {
  return randomBytes(18).toString("base64url");
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function sameHash(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const ACCESS_PATTERN = /^ssa_[A-Za-z0-9_-]{43}$/;

/** Reads `Authorization: Bearer <access token>`. Anything else is null. */
export function readBearerAccessToken(header: string | null) {
  const token = /^Bearer +(\S+) *$/i.exec(header ?? "")?.[1];
  return token && ACCESS_PATTERN.test(token) ? token : null;
}

/** PKCE (RFC 7636), S256 only: the verifier must hash to the challenge sent at the start. */
export function verifyPkce(verifier: string, challenge: string) {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  return sameHash(createHash("sha256").update(verifier).digest("base64url"), challenge);
}

export function isPkceChallenge(value: string) {
  return /^[A-Za-z0-9_-]{43}$/.test(value);
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const BLOCKED_SCHEMES = new Set(["javascript:", "data:", "file:", "vbscript:", "blob:", "about:"]);

/**
 * Where an app may send people back to: https, http only on this computer
 * (desktop apps such as Claude Code), or an app's own scheme (cursor://).
 * Never a fragment, per OAuth.
 */
export function isAllowedRedirectUri(value: string) {
  if (value.length > 500) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return Boolean(url.hostname);
  if (url.protocol === "http:") return LOOPBACK_HOSTS.has(url.hostname);
  if (BLOCKED_SCHEMES.has(url.protocol)) return false;
  // A private-use scheme for a native app needs a dot, as RFC 8252 asks (com.example.app:/cb),
  // or is a plain word scheme some apps use (cursor://...).
  return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol);
}

/**
 * Exact match, except that a loopback address may use any port: desktop apps pick a
 * free port each time (RFC 8252, section 7.3).
 */
export function redirectUriMatches(registered: readonly string[], requested: string) {
  if (registered.includes(requested)) return true;
  let asked: URL;
  try {
    asked = new URL(requested);
  } catch {
    return false;
  }
  if (asked.protocol !== "http:" || !LOOPBACK_HOSTS.has(asked.hostname)) return false;
  return registered.some((value) => {
    try {
      const known = new URL(value);
      return (
        known.protocol === "http:" &&
        known.hostname === asked.hostname &&
        known.pathname === asked.pathname &&
        known.search === asked.search
      );
    } catch {
      return false;
    }
  });
}

/** What the consent page shows as "sends you back to": a host, or the app's scheme. */
export function redirectLabel(value: string) {
  try {
    const url = new URL(value);
    return url.host || url.protocol.replace(/:$/, "");
  } catch {
    return value;
  }
}

/** The resource a token is for. Clients may add or drop a trailing slash. */
export function sameResource(requested: string, expected: string) {
  return requested.replace(/\/+$/, "") === expected.replace(/\/+$/, "");
}

/** Adds OAuth response parameters to a redirect URI, keeping what it already has. */
export function withParams(redirectUri: string, params: Record<string, string | null | undefined>) {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries(params)) {
    if (value != null) url.searchParams.set(name, value);
  }
  return url.toString();
}
