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

// The MCP endpoint must answer a real tool call, which also reads the database.
const mcpResponse = await fetch(new URL("/api/mcp", baseUrl), {
  body: JSON.stringify({
    id: 1,
    jsonrpc: "2.0",
    method: "tools/call",
    params: { arguments: { tool: "clay" }, name: "seeksmart_get_tool" }
  }),
  headers: {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json"
  },
  method: "POST"
});
const mcpBody = await mcpResponse.text();
const mcpOk = mcpResponse.ok && mcpBody.includes("pricing_checked_on");

if (!mcpOk) {
  failures.push(`${mcpResponse.status} POST /api/mcp`);
}

console.log(`${mcpResponse.status} POST /api/mcp ${mcpOk ? "(tool call ok)" : mcpBody.slice(0, 200)}`);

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
