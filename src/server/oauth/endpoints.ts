import { MCP_URL } from "@/shared/mcp";
import { OAUTH_SCOPE } from "@/shared/oauth";

// OAuth needs one exact address for the server, but production answers on both
// seeksmart.in and www (the bare one redirects). Everything is keyed to the
// address a request actually reached, as long as it is one of ours.

const PRODUCTION_ORIGIN = new URL(MCP_URL).origin;

function knownOrigins() {
  const origins = new Set([PRODUCTION_ORIGIN]);
  for (const value of [process.env.AUTH_URL, process.env.NEXT_PUBLIC_APP_URL]) {
    try {
      if (value) origins.add(new URL(value).origin);
    } catch {
      // Ignore a malformed setting; production still works.
    }
  }
  return origins;
}

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/** The origin to use for a request: the one it reached, if it is ours. */
export function oauthOrigin(url: string | URL) {
  const origin = new URL(url).origin;
  return knownOrigins().has(origin) || LOCAL_ORIGIN.test(origin) ? origin : PRODUCTION_ORIGIN;
}

/** The same, for server components and actions, which see headers rather than a URL. */
export function oauthOriginFromHeaders(headers: Headers) {
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  const proto = headers.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return host ? oauthOrigin(`${proto}://${host}`) : PRODUCTION_ORIGIN;
}

export function endpoints(origin: string) {
  return {
    authorization: `${origin}/oauth/authorize`,
    issuer: origin,
    registration: `${origin}/oauth/register`,
    resource: `${origin}/api/mcp`,
    resourceMetadata: `${origin}/.well-known/oauth-protected-resource/api/mcp`,
    revocation: `${origin}/oauth/revoke`,
    token: `${origin}/oauth/token`
  };
}

/** RFC 9728: tells an MCP client which server signs people in for it. */
export function protectedResourceMetadata(origin: string) {
  const urls = endpoints(origin);
  return {
    authorization_servers: [urls.issuer],
    bearer_methods_supported: ["header"],
    resource: urls.resource,
    resource_documentation: `${origin}/mcp`,
    resource_name: "SeekSmart",
    scopes_supported: [OAUTH_SCOPE]
  };
}

/** RFC 8414: what this authorization server supports. */
export function authorizationServerMetadata(origin: string) {
  const urls = endpoints(origin);
  return {
    authorization_endpoint: urls.authorization,
    // RFC 9207: every reply to the app says who sent it. ChatGPT relies on it.
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
    code_challenge_methods_supported: ["S256"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    issuer: urls.issuer,
    registration_endpoint: urls.registration,
    response_modes_supported: ["query"],
    response_types_supported: ["code"],
    revocation_endpoint: urls.revocation,
    revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: [OAUTH_SCOPE],
    service_documentation: `${origin}/mcp`,
    token_endpoint: urls.token,
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic", "private_key_jwt"],
    token_endpoint_auth_signing_alg_values_supported: ["RS256", "ES256"]
  };
}

/** Metadata and token endpoints are called from browsers too (MCP Inspector), without cookies. */
export const CORS_HEADERS = {
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "86400"
};

export function corsJson(body: unknown, init: ResponseInit = {}) {
  return Response.json(body, {
    ...init,
    headers: { ...CORS_HEADERS, "Cache-Control": "no-store", ...init.headers }
  });
}

/** An OAuth error response (RFC 6749, section 5.2). */
export function oauthError(error: string, description: string, status = 400, headers?: HeadersInit) {
  return corsJson({ error, error_description: description }, { headers, status });
}

export function preflight() {
  return new Response(null, { headers: CORS_HEADERS, status: 204 });
}
