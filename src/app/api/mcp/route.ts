import { after } from "next/server";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { getCatalogue } from "@/server/catalogue/snapshot";
import { assertRateLimit, getClientIp, RateLimitError } from "@/server/http/rate-limit";
import { assertSameOrigin, isApiRequestError } from "@/server/http/request";
import { readBearerKey } from "@/server/mcp/key-format";
import { CORS_HEADERS, endpoints, oauthOrigin } from "@/server/oauth/endpoints";
import { findActiveAccessToken, recordConnectionUse } from "@/server/oauth/flow";
import { readBearerAccessToken } from "@/server/oauth/format";
import { findActiveMcpKey, recordMcpKeyUse } from "@/server/mcp/keys";
import { createSeekSmartMcpServer } from "@/server/mcp/server";
import { MCP_KEYS_URL } from "@/shared/mcp";
import { OAUTH_SCOPE } from "@/shared/oauth";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const MINUTE_MS = 60 * 1000;

const mcp = createMcpHandler(() => createSeekSmartMcpServer(loadCatalogue), {
  maxRequestBodySize: 64 * 1024,
  // The catalogue pushes no events, and an idle stream would bill function time.
  maxSubscriptions: 0,
  onerror: (error) => console.error("MCP request failed.", error)
});

// Thrown messages are shown to the caller, so keep database details out.
async function loadCatalogue() {
  try {
    return await getCatalogue();
  } catch (error) {
    console.error("Catalogue load failed.", error);
    throw new Error("The SeekSmart catalogue is temporarily unavailable. Try again in a minute.");
  }
}

/**
 * Read-only MCP endpoint (Streamable HTTP, stateless). Needs a personal key or an
 * OAuth access token from signing in through the app. See docs/MCP.md.
 */
export async function POST(request: Request) {
  try {
    // Browsers on other sites have no business here; MCP clients send no Origin.
    assertSameOrigin(request);
    // Before the key check, so guessing is limited too. Hosted assistants send
    // many users through a few addresses, so this one is generous.
    assertRateLimit({ key: `mcp:${getClientIp(request)}`, limit: 300, windowMs: MINUTE_MS });

    const caller = await identify(request.headers.get("authorization"));
    if (caller === "unavailable") {
      return protocolError(503, "SeekSmart cannot check sign-ins right now. Try again in a minute.");
    }
    if (!caller) {
      return unauthorized(request, request.headers.has("authorization"));
    }
    // One allowance per key or per connected app.
    assertRateLimit({ key: `mcp-use:${caller.id}`, limit: 120, windowMs: MINUTE_MS });

    after(() =>
      caller.record().catch((error) => console.error("Recording MCP use failed.", error))
    );
  } catch (error) {
    if (error instanceof RateLimitError) {
      return protocolError(429, error.message, {
        "Retry-After": String(error.retryAfterSeconds)
      });
    }
    if (isApiRequestError(error)) {
      return protocolError(error.status, error.message);
    }
    throw error;
  }

  return mcp.fetch(request);
}

// A database outage must not look like a bad key, or people would replace good ones.
async function identify(authorization: string | null) {
  try {
    const key = readBearerKey(authorization);
    if (key) {
      const found = await findActiveMcpKey(key);
      return found ? { id: `key:${found.id}`, record: () => recordMcpKeyUse(found) } : null;
    }
    const token = readBearerAccessToken(authorization);
    if (token) {
      const found = await findActiveAccessToken(token);
      return found ? { id: `app:${found.id}`, record: () => recordConnectionUse(found) } : null;
    }
    return null;
  } catch (error) {
    console.error("MCP sign-in lookup failed.", error);
    return "unavailable" as const;
  }
}

/**
 * 401 with where to sign in (RFC 9728): MCP clients that support OAuth start the
 * sign-in from this header; people with a key read the message.
 */
function unauthorized(request: Request, sentCredentials: boolean) {
  const challenge = [
    'Bearer realm="SeekSmart"',
    `resource_metadata="${endpoints(oauthOrigin(request.url)).resourceMetadata}"`,
    `scope="${OAUTH_SCOPE}"`,
    ...(sentCredentials ? ['error="invalid_token"'] : [])
  ].join(", ");
  return protocolError(
    401,
    sentCredentials
      ? `This SeekSmart key or sign-in is wrong, expired or revoked. Connect again, or create a key at ${MCP_KEYS_URL}`
      : `SeekSmart needs you to sign in. Connect your app, or create a free key at ${MCP_KEYS_URL}`,
    { "WWW-Authenticate": challenge }
  );
}

function protocolError(status: number, message: string, headers?: Record<string, string>) {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32000, message } },
    // Lets browser-based clients (MCP Inspector) read the sign-in challenge.
    { headers: { "Access-Control-Expose-Headers": CORS_HEADERS["Access-Control-Expose-Headers"], ...headers }, status }
  );
}
