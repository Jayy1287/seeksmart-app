import { createMcpHandler } from "@modelcontextprotocol/server";
import { getCatalogue } from "@/server/catalogue/snapshot";
import { assertRateLimit, getClientIp, RateLimitError } from "@/server/http/rate-limit";
import { assertSameOrigin, isApiRequestError } from "@/server/http/request";
import { createSeekSmartMcpServer } from "@/server/mcp/server";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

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

/** Public, read-only MCP endpoint (Streamable HTTP, stateless). See docs/MCP.md. */
export async function POST(request: Request) {
  try {
    // Browsers on other sites have no business here; MCP clients send no Origin.
    assertSameOrigin(request);
    assertRateLimit({
      // Hosted assistants send many users through a few addresses.
      key: `mcp:${getClientIp(request)}`,
      limit: 300,
      windowMs: 60 * 1000
    });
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

function protocolError(status: number, message: string, headers?: HeadersInit) {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32000, message } },
    { headers, status }
  );
}
