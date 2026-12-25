import assert from "node:assert/strict";
import { fitDescription, fitTitle } from "./meta-text";
import { safeLocalPath } from "./safe-path";
import { isSlug } from "./slug";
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

// A null byte in a query or slug never reaches Postgres, which would answer with an error.
assert.equal(parseToolsPageQuery({ q: "\u0000" }).q, undefined);
assert.equal(parseToolsPageQuery({ q: "inv\u0000oice" }).q, "invoice");
assert.equal(isSlug("clay"), true);
assert.equal(isSlug("ai-for-x-2"), true);
for (const bad of ["\u0000", "Clay", "a--b", "-a", "a_b", "", "x".repeat(161)]) assert.equal(isSlug(bad), false, bad);

// Titles and descriptions fit what search results show.
assert.equal(fitTitle("Short name review, pricing, and alternatives", "x"), "Short name review, pricing, and alternatives");
assert.equal(
  fitTitle("Moen Flo Smart Water Monitor and Shutoff review, pricing, and alternatives", "Moen Flo Smart Water Monitor and Shutoff: pricing and alternatives", "Moen Flo Smart Water Monitor and Shutoff"),
  "Moen Flo Smart Water Monitor and Shutoff"
);
assert.ok(fitTitle("a ".repeat(80)).length <= 58);
const long = "First sentence explains the plan in enough words to be useful here. ".repeat(4);
assert.ok(fitDescription(long).length <= 160);
assert.ok(fitDescription(long).endsWith("."));

console.log("Request input tests passed.");
