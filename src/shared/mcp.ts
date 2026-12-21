// Public facts about the MCP server, shared by its page and its test.

/** The www address on purpose: the bare domain redirects and some clients do not follow. */
export const MCP_URL = "https://www.seeksmart.in/api/mcp";

export const MCP_KEYS_URL = "https://www.seeksmart.in/dashboard/keys";

/** Stands in for a real key in instructions. */
const KEY_PLACEHOLDER = "YOUR_KEY";

/** Without a key, Claude Code signs in through the browser (OAuth) on first use. */
export function claudeCodeCommand(key?: string) {
  const base = `claude mcp add --transport http --scope user seeksmart ${MCP_URL}`;
  // The header goes last: the flag takes several values and would swallow the address.
  return key ? `${base} --header "Authorization: Bearer ${key}"` : base;
}

/** For apps that sign in themselves (OAuth). */
export const MCP_CONFIG = JSON.stringify({ mcpServers: { seeksmart: { type: "http", url: MCP_URL } } }, null, 2);

/** For apps that only take a fixed header. */
export const MCP_CONFIG_WITH_KEY = JSON.stringify(
  {
    mcpServers: {
      seeksmart: { type: "http", url: MCP_URL, headers: { Authorization: `Bearer ${KEY_PLACEHOLDER}` } }
    }
  },
  null,
  2
);

/** Every tool the server offers, in plain words. The server test checks the names. */
export const MCP_TOOLS = [
  { name: "seeksmart_discover", title: "Start from a problem", body: "Say what takes too long. Get the job and the tools for it." },
  { name: "seeksmart_search_tools", title: "Search the tools", body: "By name, industry, region, price or what it connects to." },
  { name: "seeksmart_get_tool", title: "Read the full entry", body: "Price, evidence, limits and who should skip it." },
  { name: "seeksmart_compare_tools", title: "Compare side by side", body: "Two to four tools on the same points." },
  { name: "seeksmart_search_use_cases", title: "Browse the jobs", body: "Everything the catalogue covers, searchable." },
  { name: "seeksmart_get_use_case", title: "Plan the work", body: "Steps, what you need and how to measure it." },
  { name: "seeksmart_search_opportunities", title: "Find where AI fits", body: "Ideas by industry or part of the business." }
] as const;
