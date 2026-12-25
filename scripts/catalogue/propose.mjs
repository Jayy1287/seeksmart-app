// Before anyone researches a suggested tool: is it listed already, was it turned down,
// and what does a finished record need? Works offline on the catalogue files; reading the
// vendor's pages is the researcher's job, as catalogue/STANDARD.md describes.

import { registrableDomain, SHARED_PLATFORMS as SHARED } from "./web.mjs";

export const slugify = (value) =>
  String(value)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};

// On a shared platform the product is the subdomain (acme.github.io) or the first part of
// the path (github.com/acme/tool), not the platform.
function guessName(url, host, domain) {
  let word = domain.split(".")[0];
  if (SHARED.has(domain)) {
    const sub = host.slice(0, -domain.length - 1).split(".").pop();
    const segments = new URL(url).pathname.split("/").filter(Boolean);
    word = sub || segments.at(-1) || word;
  }
  return word.replace(/^./, (letter) => letter.toUpperCase());
}

/** Duplicate check and a record skeleton for a tool someone suggests. */
export function propose({ url, name, tools, rejected, today }) {
  const host = hostOf(url);
  if (!host || !/^https:$/.test(new URL(url).protocol)) throw new Error("Give the tool's https:// address.");
  const domain = registrableDomain(host);
  const displayName = name?.trim() || guessName(url, host, domain);
  const slug = slugify(displayName);
  if (!slug) throw new Error(`"${displayName}" gives no slug: pass --name with Latin letters or digits.`);

  const matches = [];
  for (const [kind, records] of [["listed", tools], ["rejected", rejected]]) {
    for (const record of records) {
      const theirHost = hostOf(record.websiteUrl);
      let why = null;
      if (record.slug === slug) why = "same slug";
      else if (theirHost === host && !SHARED.has(domain)) why = "same website";
      else if (theirHost === host) why = "same address on a shared platform; check the path";
      else if (theirHost && registrableDomain(theirHost) === domain && !SHARED.has(domain)) why = "same company domain";
      else if (record.name && slugify(record.name) === slug) why = "same name";
      if (why) matches.push({ kind, slug: record.slug, name: record.name, websiteUrl: record.websiteUrl, why, ...(kind === "rejected" ? { reason: record.reason } : {}) });
    }
  }
  const mentionedBy = tools
    .filter((tool) => (tool.alternatives ?? []).some((alternative) => slugify(alternative) === slug))
    .map((tool) => tool.slug);
  const blocking = matches.some((match) => match.kind === "listed" && ["same slug", "same website"].includes(match.why));

  return {
    url,
    suggestedSlug: slug,
    verdict: blocking
      ? "Already listed: improve the existing record instead."
      : matches.some((match) => match.kind === "rejected")
        ? "Turned down before: research only if the reason no longer holds, then remove the rejected record."
        : "New: research it against catalogue/STANDARD.md.",
    matches,
    namedAsAlternativeBy: mentionedBy,
    blocking,
    file: `catalogue/tools/${slug}.json`,
    record: {
      slug,
      name: displayName,
      vendor: "",
      websiteUrl: url,
      slice: "",
      categorySlug: "",
      shortDescription: "",
      longDescription: "",
      edge: { types: [], why: "", assistantInstead: "" },
      bestFor: "",
      notFor: "",
      audience: [],
      industries: [],
      regions: { availability: ["global"], note: null },
      pricingType: "PAID",
      hasFreePlan: false,
      startingPrice: null,
      pricingNote: "",
      integrations: [],
      alternatives: [],
      useCases: [{ slug: "", fitScore: 0, bestFor: "", limitations: "", implementationNote: "" }],
      evidence: "",
      sources: [],
      checkedAt: today
    },
    next: [
      "Read catalogue/STANDARD.md; the tool must pass all four tests in section 1.",
      "Pick the slice whose use cases it serves and run `node scripts/catalogue.mjs brief <slice>` for the allowed values.",
      "Open the vendor's product and pricing pages and one independent source; fill every field in your own words.",
      "Save the record (or a rejected record with a specific reason) and run `node scripts/catalogue.mjs check`.",
      "Run `node scripts/catalogue.mjs diff` to see what publishing would change."
    ]
  };
}
