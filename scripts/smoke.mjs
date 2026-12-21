const baseUrl = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";

const paths = [
  "/",
  "/tools",
  "/use-cases",
  "/industries",
  "/opportunities",
  "/audit",
  "/tools/clay",
  "/discover",
  "/discover?q=chase+unpaid+invoices",
  "/use-cases/customer-support",
  "/methodology",
  "/mcp",
  "/sitemap.xml",
  "/robots.txt",
  "/feedback",
  "/privacy",
  "/terms",
  "/api/v1/health"
];

const failures = [];

for (const path of paths) {
  const url = new URL(path, baseUrl);
  const response = await fetch(url, {
    redirect: "manual"
  });
  // An unread body keeps the connection open and stops the script from exiting.
  await response.arrayBuffer();

  if (response.status < 200 || response.status >= 400) {
    failures.push(`${response.status} ${path}`);
  }

  console.log(`${response.status} ${path}`);
}

// The MCP endpoint must refuse callers without a key. With SMOKE_MCP_KEY set, it
// must also answer a real tool call, which reads the database.
async function callMcp(key) {
  const response = await fetch(new URL("/api/mcp", baseUrl), {
    body: JSON.stringify({
      id: 1,
      jsonrpc: "2.0",
      method: "tools/call",
      params: { arguments: { tool: "clay" }, name: "seeksmart_get_tool" }
    }),
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(key ? { Authorization: `Bearer ${key}` } : {})
    },
    method: "POST"
  });
  return { body: await response.text(), response };
}

function reportMcp(label, { body, response }, ok) {
  if (!ok) {
    failures.push(`${response.status} POST /api/mcp (${label})`);
  }
  console.log(`${response.status} POST /api/mcp (${label}) ${ok ? "ok" : body.slice(0, 200)}`);
}

const refused = await callMcp();
reportMcp(
  "no key",
  refused,
  refused.response.status === 401 && refused.response.headers.has("www-authenticate")
);

// Apps that sign in with OAuth follow the 401 to the discovery documents. The issuer
// must match exactly, or clients refuse the metadata.
{
  const challenge = refused.response.headers.get("www-authenticate") ?? "";
  const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
  const resource = metadataUrl ? await fetch(metadataUrl).then((r) => (r.ok ? r.json() : null)) : null;
  const issuer = resource?.authorization_servers?.[0];
  const server = issuer
    ? await fetch(`${issuer}/.well-known/oauth-authorization-server`).then((r) => (r.ok ? r.json() : null))
    : null;
  const ok =
    Boolean(resource?.resource?.endsWith("/api/mcp")) &&
    server?.issuer === issuer &&
    server?.code_challenge_methods_supported?.includes("S256") &&
    server?.client_id_metadata_document_supported === true;
  if (!ok) failures.push(`OAuth discovery (${metadataUrl ?? "no resource_metadata in WWW-Authenticate"})`);
  console.log(`${ok ? "ok" : "FAILED"} OAuth discovery -> issuer ${issuer ?? "none"}`);
}

if (process.env.SMOKE_MCP_KEY) {
  const answered = await callMcp(process.env.SMOKE_MCP_KEY);
  reportMcp("with key", answered, answered.response.ok && answered.body.includes("pricing_checked_on"));
}

// Running the audit needs an account: anonymous visitors must be sent to login.
const gatedPaths = ["/audit/questions", "/audit/questions?industry=ecommerce"];

for (const path of gatedPaths) {
  const response = await fetch(new URL(path, baseUrl), { redirect: "manual" });
  await response.arrayBuffer();
  const location = response.headers.get("location") ?? "";

  if (response.status < 300 || response.status >= 400 || !location.includes("/login?callbackUrl=")) {
    failures.push(`${response.status} ${path} (expected redirect to /login, got "${location}")`);
  }

  console.log(`${response.status} ${path} -> ${location}`);
}

if (failures.length > 0) {
  console.error(`Smoke check failed:\n${failures.join("\n")}`);
  process.exit(1);
}
