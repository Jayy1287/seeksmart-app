import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readBaseToolFits } from "./base-fits";

// Guards the catalogue data itself: every score must be a distinct, sourced
// judgement, so constants and template text cannot come back unnoticed.

const entries = readBaseToolFits();
const seed = readFileSync("prisma/seed.ts", "utf8");
assert.ok(!/fitScore\s*:/.test(seed), "seed.ts must not set fit scores");

const slugs = entries.map((entry) => entry.slug);
assert.equal(new Set(slugs).size, slugs.length, "duplicate tool");

const texts = new Map<string, string>();
for (const entry of entries) {
  const useCases = [...entry.useCases, ...entry.removed].map(({ slug }) => slug);
  assert.equal(new Set(useCases).size, useCases.length, `${entry.slug}: duplicate use case`);

  for (const fit of entry.useCases) {
    for (const text of [fit.bestFor, fit.limitations, fit.implementationNote]) {
      const where = `${entry.slug}/${fit.slug}`;
      assert.ok(!texts.has(text), `${where} repeats the text of ${texts.get(text)}: ${text}`);
      texts.set(text, where);
    }
  }
}

const scored = entries.filter((entry) => entry.useCases.length > 1);
const flat = scored.filter((entry) => new Set(entry.useCases.map((fit) => fit.fitScore)).size === 1);
assert.ok(
  flat.length <= scored.length * 0.1,
  `Too many tools score the same for every use case: ${flat.map((entry) => entry.slug).join(", ")}`
);

console.log(`Base tool fit data tests passed (${entries.length} tools).`);
