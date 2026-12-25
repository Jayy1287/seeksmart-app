import assert from "node:assert/strict";
import { orderBySlugs, rankedSlugs } from "./ranked-slugs";
import { buildSearchIndex } from "./search";

type Item = { slug: string; name: string; text: string; free: boolean };

const items: Item[] = [
  {
    slug: "chaser",
    name: "Chaser",
    text: "Chase unpaid invoices automatically",
    free: false
  },
  {
    slug: "ledger",
    name: "Ledger",
    text: "Send invoices and track payments",
    free: true
  },
  {
    slug: "notes",
    name: "Notes",
    text: "Transcribe meetings into action items",
    free: true
  },
  { slug: "crm", name: "CRM", text: "Track leads and deals", free: true }
];
const index = buildSearchIndex(items, (item) => [
  { text: item.name, weight: 4 },
  { text: item.text, weight: 2 }
]);

// A multi-word phrase finds tools that share any of its words, best first.
assert.deepEqual(
  rankedSlugs(index, "chase unpaid invoices", () => true),
  ["chaser", "ledger"]
);
assert.deepEqual(
  rankedSlugs(index, "transcribe meetings", () => true),
  ["notes"]
);

// Filters apply to ranked hits.
assert.deepEqual(
  rankedSlugs(index, "chase unpaid invoices", (item) => item.free),
  ["ledger"]
);

// Substring matches follow, without repeats.
assert.deepEqual(
  rankedSlugs(index, "invoices", () => true, ["ledger", "newer-tool"]),
  ["chaser", "ledger", "newer-tool"]
);
assert.deepEqual(
  rankedSlugs(index, "", () => true),
  []
);

// Rows come back in slug order; missing rows drop out.
assert.deepEqual(
  orderBySlugs([{ slug: "b" }, { slug: "a" }], ["a", "gone", "b"]).map(
    (row) => row.slug
  ),
  ["a", "b"]
);

console.log("ranked-slugs tests passed");
