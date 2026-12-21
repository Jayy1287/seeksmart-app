import { assertRateLimit, getClientIp, RateLimitError } from "@/server/http/rate-limit";
import { OAuthError } from "./clients";
import { oauthError } from "./endpoints";

/** Token and revoke requests are form-encoded (RFC 6749); JSON is accepted as a courtesy. */
export async function readForm(request: Request) {
  const text = await request.text();
  if (text.length > 16 * 1024) throw new OAuthError("invalid_request", "The request is too large.");
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    try {
      const body = JSON.parse(text) as Record<string, unknown>;
      return new URLSearchParams(
        Object.entries(body).flatMap(([name, value]) => (typeof value === "string" ? [[name, value]] : []))
      );
    } catch {
      throw new OAuthError("invalid_request", "The body is not valid JSON.");
    }
  }
  return new URLSearchParams(text);
}

export function limitByIp(request: Request, name: string, limit: number, windowMs: number) {
  assertRateLimit({ key: `oauth-${name}:${getClientIp(request)}`, limit, windowMs });
}

/** Turns known failures into OAuth error responses; anything else is a real bug. */
export async function handleOAuth(run: () => Promise<Response>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof OAuthError) {
      const headers: Record<string, string> =
        error.status === 401 ? { "WWW-Authenticate": 'Basic realm="SeekSmart"' } : {};
      return oauthError(error.error, error.description, error.status, headers);
    }
    if (error instanceof RateLimitError) {
      return oauthError("slow_down", error.message, 429, { "Retry-After": String(error.retryAfterSeconds) });
    }
    console.error("OAuth request failed.", error);
    return oauthError("server_error", "Something went wrong. Try again in a minute.", 500);
  }
}
