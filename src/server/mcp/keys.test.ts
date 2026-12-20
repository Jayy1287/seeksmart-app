import assert from "node:assert/strict";
import { addDays, latestExpiryDay, parseExpiryDay } from "@/shared/mcp-keys";
import { generateMcpKey, hashMcpKey, readBearerKey } from "./key-format";

const key = generateMcpKey();
assert.match(key, /^ssk_[A-Za-z0-9_-]{43}$/);
assert.notEqual(key, generateMcpKey());
assert.match(hashMcpKey(key), /^[0-9a-f]{64}$/);
assert.notEqual(hashMcpKey(key), hashMcpKey(generateMcpKey()));

assert.equal(readBearerKey(`Bearer ${key}`), key);
assert.equal(readBearerKey(`bearer ${key}`), key);
for (const bad of [null, "", key, `Basic ${key}`, "Bearer ", `Bearer ${key}x`, `Bearer ${key} extra`, "Bearer YOUR_KEY"]) {
  assert.equal(readBearerKey(bad), null, String(bad));
}

const now = new Date("2026-12-20T10:00:00Z");
assert.equal(latestExpiryDay(now), "2027-06-20");
assert.equal(latestExpiryDay(new Date("2026-08-31T10:00:00Z")), "2027-02-28");
assert.equal(latestExpiryDay(new Date("2027-08-31T10:00:00Z")), "2028-02-29");
assert.equal(addDays(now, 30), "2027-01-19");

assert.equal(parseExpiryDay("2026-12-20", now)?.toISOString(), "2026-12-20T23:59:59.999Z");
assert.equal(parseExpiryDay("2027-06-20", now)?.toISOString(), "2027-06-20T23:59:59.999Z");
for (const bad of ["2026-12-19", "2027-06-21", "2027-02-31", "2027-13-01", "", "soon", "2027-01-01T00:00:00Z"]) {
  assert.equal(parseExpiryDay(bad, now), null, bad);
}

console.log("MCP key tests passed.");
