// Runs the catalogue research. Progress is worked out from the files in
// catalogue/, so any person or agent can stop and resume at any point.
//
//   node scripts/catalogue.mjs status          what is done and what is next
//   node scripts/catalogue.mjs next [n]        the next n unfinished slices
//   node scripts/catalogue.mjs brief <slice>   everything needed to research one
//   node scripts/catalogue.mjs check [slice]   validate (exit code 1 on errors)

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.join(process.cwd(), "catalogue");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const errors = [];

function readAll(folder) {
  return readdirSync(path.join(root, folder))
    .filter((file) => file.endsWith(".json"))
    .flatMap((file) => {
      try {
        return [{ file: `${folder}/${file}`, id: file.slice(0, -5), ...read(path.join(root, folder, file)) }];
      } catch (error) {
        errors.push(`${folder}/${file}: ${error.message}`);
        return [];
      }
    });
}

const taxonomy = read(path.join(root, "taxonomy.json"));
const tools = readAll("tools");
const rejected = readAll("rejected");
const finished = readAll("slices");
const slugSet = (key) => new Set(taxonomy[key].map(({ slug }) => slug));
const useCases = new Map(taxonomy.useCases.map((item) => [item.slug, item]));
const slices = new Map(taxonomy.slices.map((item) => [item.id, item]));
const decided = new Set([...tools, ...rejected].map(({ id }) => id));
const finishedIds = new Set(finished.map(({ id }) => id));

const slugify = (value) =>
  value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// The earlier catalogue, each tool in the slice that owns its strongest use case.
function earlierTools() {
  const data = path.join(process.cwd(), "prisma", "data");
  const all = [
    ...read(path.join(data, "tools-v2.json")).map((tool) => ({ ...tool, slug: slugify(tool.name) })),
    ...read(path.join(data, "base-tool-fits.json"))
  ];
  return all
    .filter(({ slug }) => !taxonomy.baselines.includes(slug))
    .map((tool) => {
      const best = [...tool.useCases]
        .sort((a, b) => b.fitScore - a.fitScore)
        .find(({ slug }) => slug !== "general-assistant")?.slug;
      const slice = taxonomy.slices.find((item) => item.useCases.includes(best));
      return { slug: tool.slug, note: tool.note, slice: slice?.id ?? "knowledge-and-search" };
    });
}
const earlier = earlierTools();

function progress(slice) {
  return {
    ...slice,
    accepted: tools.filter((tool) => tool.slice === slice.id).length,
    done: finishedIds.has(slice.id),
    toVet: earlier.filter((tool) => tool.slice === slice.id && !decided.has(tool.slug))
  };
}

function check(only) {
  const inScope = (record) => !only || record.slice === only;
  const fail = (record, message) => inScope(record) && errors.push(`${record.file}: ${message}`);
  const known = (record, label, values, allowed) => {
    if (!Array.isArray(values)) return fail(record, `${label} must be an array`);
    for (const value of values) if (!allowed.has(value)) fail(record, `unknown ${label}: ${value}`);
  };
  const text = (record, label, value, min, max) => {
    if (typeof value !== "string" || value.trim().length < min || value.length > max) {
      fail(record, `${label} must be ${min}-${max} characters (is ${value?.length ?? "missing"})`);
    } else if (value.includes("\u2014")) fail(record, `${label} has an em dash`);
  };
  const isUrl = (value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  };
  const industries = slugSet("industries");
  const regions = slugSet("regions");
  const audiences = new Set(["individual", "small-team", "mid-market", "enterprise"]);
  const seenSites = new Map();
  const seenText = new Map();

  for (const tool of tools) {
    if (tool.id !== tool.slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(tool.slug)) fail(tool, "slug must match the file name");
    if (!slices.has(tool.slice)) errors.push(`${tool.file}: unknown slice ${tool.slice}`);
    if (taxonomy.baselines.includes(tool.slug)) fail(tool, "general assistants are not listed");
    if (rejected.some(({ id }) => id === tool.id)) fail(tool, "is also in rejected/");
    for (const key of ["name", "vendor"]) text(tool, key, tool[key], 1, 120);
    if (!slugSet("categories").has(tool.categorySlug)) fail(tool, `unknown category ${tool.categorySlug}`);
    text(tool, "shortDescription", tool.shortDescription, 50, 170);
    text(tool, "longDescription", tool.longDescription, 400, 1000);
    text(tool, "edge.why", tool.edge?.why, 80, 400);
    text(tool, "edge.assistantInstead", tool.edge?.assistantInstead, 40, 300);
    known(tool, "edge.types", tool.edge?.types, new Set(taxonomy.edges));
    if (!tool.edge?.types?.length) fail(tool, "needs at least one edge");
    text(tool, "bestFor", tool.bestFor, 40, 240);
    text(tool, "notFor", tool.notFor, 40, 240);
    text(tool, "evidence", tool.evidence, 40, 300);
    text(tool, "pricingNote", tool.pricingNote, 10, 300);
    known(tool, "audience", tool.audience, audiences);
    if (!tool.audience?.length) fail(tool, "needs an audience");
    known(tool, "industries", tool.industries, industries);
    known(tool, "regions", tool.regions?.availability, regions);
    if (!tool.regions?.availability?.length) fail(tool, "needs a region");
    if (!["FREE", "FREEMIUM", "PAID"].includes(tool.pricingType)) fail(tool, "bad pricingType");
    if (typeof tool.hasFreePlan !== "boolean") fail(tool, "hasFreePlan must be true or false");
    if (tool.startingPrice !== null && !(Number.isFinite(tool.startingPrice) && tool.startingPrice >= 0)) fail(tool, "bad startingPrice");
    if (!Array.isArray(tool.integrations) || tool.integrations.length > 8) fail(tool, "integrations: array of up to 8");
    if (!Array.isArray(tool.alternatives) || tool.alternatives.length > 4) fail(tool, "alternatives: array of up to 4");
    if (!isUrl(tool.websiteUrl)) fail(tool, "bad websiteUrl");
    if (!Array.isArray(tool.sources) || new Set(tool.sources).size < 2 || !tool.sources.every(isUrl)) fail(tool, "needs at least 2 https sources");
    if (!/^\d{4}-\d\d-\d\d$/.test(tool.checkedAt ?? "")) fail(tool, "bad checkedAt");

    const fits = Array.isArray(tool.useCases) ? tool.useCases : [];
    if (fits.length < 1 || fits.length > 4) fail(tool, "needs 1 to 4 use cases");
    if (new Set(fits.map(({ slug }) => slug)).size !== fits.length) fail(tool, "duplicate use case");
    for (const fit of fits) {
      if (!useCases.has(fit.slug)) fail(tool, `unknown use case ${fit.slug}`);
      if (!Number.isInteger(fit.fitScore) || fit.fitScore < 60 || fit.fitScore > 95) fail(tool, `${fit.slug}: fitScore must be 60-95`);
      for (const key of ["bestFor", "limitations", "implementationNote"]) {
        text(tool, `${fit.slug}.${key}`, fit[key], 30, 240);
        if (seenText.has(fit[key])) fail(tool, `${fit.slug}.${key} repeats ${seenText.get(fit[key])}`);
        seenText.set(fit[key], tool.slug);
      }
    }
    const site = String(tool.websiteUrl).replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "").toLowerCase();
    if (seenSites.has(site)) fail(tool, `same website as ${seenSites.get(site)}`);
    seenSites.set(site, tool.slug);
  }

  for (const record of rejected) {
    if (record.id !== record.slug) fail(record, "slug must match the file name");
    text(record, "reason", record.reason, 30, 400);
  }

  const opportunitySlugs = new Map();
  for (const slice of finished) {
    const plan = slices.get(slice.id);
    if (!plan || slice.slice !== slice.id) {
      errors.push(`${slice.file}: unknown slice`);
      continue;
    }
    const detailed = new Set((slice.useCases ?? []).map(({ slug }) => slug));
    for (const slug of plan.useCases) {
      if (!detailed.has(slug)) fail(slice, `missing use case detail: ${slug}`);
      const count = tools.filter((tool) => tool.useCases?.some((fit) => fit.slug === slug)).length;
      if (count === 0) fail(slice, `no tool for ${slug}`);
    }
    for (const item of slice.useCases ?? []) {
      for (const [key, min] of [["painPoints", 2], ["requiredInputs", 2], ["successMetrics", 2], ["implementationSteps", 3], ["asks", 6]]) {
        if (!Array.isArray(item[key]) || item[key].length < min) fail(slice, `${item.slug}.${key} needs at least ${min}`);
      }
      text(slice, `${item.slug}.outcome`, item.outcome, 20, 240);
      level(slice, item);
    }
    if (!slice.opportunities?.length) fail(slice, "needs an opportunity");
    for (const item of slice.opportunities ?? []) {
      if (opportunitySlugs.has(item.slug)) fail(slice, `opportunity ${item.slug} also in ${opportunitySlugs.get(item.slug)}`);
      opportunitySlugs.set(item.slug, slice.id);
      for (const key of ["name", "description", "painPoint", "expectedBenefit", "startingPoint"]) text(slice, `${item.slug}.${key}`, item[key], 8, 400);
      if (!slugSet("businessFunctions").has(item.businessFunction)) fail(slice, `unknown businessFunction ${item.businessFunction}`);
      known(slice, "industries", item.industries, industries);
      known(slice, "useCases", item.useCases, new Set(useCases.keys()));
      level(slice, item);
    }
    for (const tool of progress(plan).toVet) fail(slice, `existing tool not decided: ${tool.slug}`);
    text(slice, "summary", slice.summary, 60, 900);
  }
  function level(record, item) {
    for (const key of ["effortLevel", "riskLevel"]) {
      if (!["LOW", "MEDIUM", "HIGH"].includes(item[key])) fail(record, `${item.slug}.${key} must be LOW, MEDIUM or HIGH`);
    }
  }
}

const [command = "status", argument] = process.argv.slice(2);
const rows = taxonomy.slices.map(progress);

if (command === "status") {
  for (const row of rows) {
    const state = row.done ? "done   " : row.accepted ? "partial" : "todo   ";
    console.log(`${state} ${row.id.padEnd(30)} ${String(row.accepted).padStart(3)}/${row.target}  to re-vet: ${row.toVet.length}`);
  }
  console.log(`\n${tools.length} accepted, ${rejected.length} rejected, ${finishedIds.size}/${rows.length} slices done.`);
} else if (command === "next") {
  console.log(rows.filter((row) => !row.done).slice(0, Number(argument) || 8).map((row) => row.id).join("\n"));
} else if (command === "brief") {
  const row = rows.find(({ id }) => id === argument);
  if (!row) throw new Error(`Unknown slice: ${argument}`);
  const own = tools.filter((tool) => tool.slice === row.id);
  console.log(
    JSON.stringify(
      {
        slice: row.id,
        name: row.name,
        target: row.target,
        useCases: row.useCases.map((slug) => useCases.get(slug)),
        existingToolsToVet: row.toVet.map(({ slug, note }) => (note ? `${slug} (${note})` : slug)),
        alreadyDoneInThisSlice: own.map(({ slug }) => slug),
        rejectedInThisSlice: rejected.filter((item) => item.slice === row.id).map(({ slug }) => slug),
        acceptedElsewhere: tools.filter((tool) => tool.slice !== row.id).map(({ slug }) => slug).join(" "),
        allowed: {
          categories: [...slugSet("categories")].join(" "),
          industries: [...slugSet("industries")].join(" "),
          regions: taxonomy.regions.map(({ slug, name }) => `${slug} = ${name}`),
          businessFunctions: [...slugSet("businessFunctions")].join(" "),
          allUseCases: [...useCases.keys()].join(" ")
        }
      },
      null,
      1
    )
  );
} else if (command === "check") {
  check(argument);
  if (errors.length) console.error(errors.join("\n"));
  console.log(`${tools.length} tools, ${rejected.length} rejected, ${finished.length} slices checked: ${errors.length} problems.`);
  process.exitCode = errors.length ? 1 : 0;
} else {
  throw new Error(`Unknown command: ${command}`);
}
