import { after } from "next/server";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { getCatalogue } from "@/server/catalogue/snapshot";
import { assertRateLimit, getClientIp, RateLimitError } from "@/server/http/rate-limit";
import { assertSameOrigin, isApiRequestError } from "@/server/http/request";
import { readBearerKey } from "@/server/mcp/key-format";
import { findActiveMcpKey, recordMcpKeyUse } from "@/server/mcp/keys";
import { createSeekSmartMcpServer } from "@/server/mcp/server";
import { MCP_KEYS_URL } from "@/shared/mcp";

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

/** Read-only MCP endpoint (Streamable HTTP, stateless). Needs a personal key. See docs/MCP.md. */
export async function POST(request: Request) {
  try {
    // Browsers on other sites have no business here; MCP clients send no Origin.
    assertSameOrigin(request);
    // Before the key check, so guessing is limited too. Hosted assistants send
    // many users through a few addresses, so this one is generous.
    assertRateLimit({ key: `mcp:${getClientIp(request)}`, limit: 300, windowMs: MINUTE_MS });

    const key = readBearerKey(request.headers.get("authorization"));
    const activeKey = key ? await lookUpKey(key) : null;
    if (activeKey === "unavailable") {
      return protocolError(503, "SeekSmart cannot check keys right now. Try again in a minute.");
    }
    if (!activeKey) {
      return unauthorized(request.headers.has("authorization"));
    }
    assertRateLimit({ key: `mcp-key-use:${activeKey.id}`, limit: 120, windowMs: MINUTE_MS });

    after(() =>
      recordMcpKeyUse(activeKey).catch((error) => console.error("Recording MCP key use failed.", error))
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
async function lookUpKey(key: string) {
  try {
    return await findActiveMcpKey(key);
  } catch (error) {
    console.error("MCP key lookup failed.", error);
    return "unavailable" as const;
  }
}

function unauthorized(sentCredentials: boolean) {
  return protocolError(
    401,
    sentCredentials
      ? `This SeekSmart key is wrong, expired or revoked. Create a new one at ${MCP_KEYS_URL}`
      : `SeekSmart needs a key. Create one free at ${MCP_KEYS_URL}`,
    {
      "WWW-Authenticate": `Bearer realm="SeekSmart"${sentCredentials ? ', error="invalid_token"' : ""}`
    }
  );
}

function protocolError(status: number, message: string, headers?: HeadersInit) {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32000, message } },
    { headers, status }
  );
}
