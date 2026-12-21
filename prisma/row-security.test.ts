import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Supabase exposes every public table through its web API unless row security
// is on. Every table a migration creates must also have it turned on in some
// migration, so a new table cannot quietly reopen that door.

const dir = "prisma/migrations";
const sql = readdirSync(dir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => readFileSync(join(dir, entry.name, "migration.sql"), "utf8"))
  .join("\n");

const names = (pattern: RegExp) => new Set([...sql.matchAll(pattern)].map((match) => match[1]));
const created = names(/CREATE TABLE (?:IF NOT EXISTS )?"([^"]+)"/g);
const secured = names(/ALTER TABLE "([^"]+)" ENABLE ROW LEVEL SECURITY/g);
const disabled = names(/ALTER TABLE "([^"]+)" DISABLE ROW LEVEL SECURITY/g);

assert.ok(created.size > 20, `expected the full schema, found ${created.size} tables`);
assert.equal(disabled.size, 0, `row security turned off for: ${[...disabled].join(", ")}`);

const open = [...created, "_prisma_migrations"].filter((table) => !secured.has(table));
assert.deepEqual(open, [], `tables without row security: ${open.join(", ")}`);

console.log(`Row security: all ${created.size + 1} tables covered.`);
