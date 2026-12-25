import assert from "node:assert/strict";
import { safeLocalPath } from "./safe-path";
import { parseToolsPageQuery } from "./validation";

// Redirect targets stay on this site.
for (const bad of [
  "//evil.com",
  "/\\evil.com",
  "/\tevil.com",
  "/\t/evil.com",
  "https://evil.com",
  "evil.com",
  "/api/mcp",
  "/api",
  "",
  undefined,
  `/${"a".repeat(600)}`
]) {
  assert.equal(safeLocalPath(bad), "/dashboard", String(bad));
}
assert.equal(safeLocalPath("/tools/clay?tab=fit#use"), "/tools/clay?tab=fit#use");
assert.equal(safeLocalPath("/apiary"), "/apiary");
assert.equal(safeLocalPath("//evil.com", "/"), "/");

// The directory page tidies whatever the address bar holds instead of failing.
assert.deepEqual(parseToolsPageQuery({}), {
  category: undefined,
  limit: 24,
  page: 1,
  pricing: undefined,
  q: undefined
});
const messy = parseToolsPageQuery({
  limit: "999",
  page: ["3", "4"],
  pricing: "free",
  q: [`  ${"a".repeat(200)}  `, "b"]
});
assert.equal(messy.q?.length, 120);
assert.equal(messy.pricing, "FREE");
assert.equal(messy.page, 3);
assert.equal(messy.limit, 24);
assert.equal(parseToolsPageQuery({ pricing: "cheap", page: "-2" }).pricing, undefined);
assert.equal(parseToolsPageQuery({ page: "-2" }).page, 1);
assert.equal(parseToolsPageQuery({ q: "   " }).q, undefined);

console.log("Request input tests passed.");
