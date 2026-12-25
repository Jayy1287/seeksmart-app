// Runs the catalogue: research, validation, and keeping it fresh once it is live.
// Progress is worked out from the files in catalogue/, so any person or agent can stop
// and resume at any point.
//
//   node scripts/catalogue.mjs status          what is done, how fresh it is, what is flagged
//   node scripts/catalogue.mjs next [n]        the next n unfinished slices
//   node scripts/catalogue.mjs brief <slice>   everything needed to research one
//   node scripts/catalogue.mjs check [slice]   validate (exit code 1 on errors)
//
//   node scripts/catalogue.mjs recheck         read vendor pages again and flag what changed
//   node scripts/catalogue.mjs report          rebuild the report after verifying, reading nothing
//   node scripts/catalogue.mjs stale           tools by how long ago they were verified
//   node scripts/catalogue.mjs ignore ...      silence one finding that is not a problem
//   node scripts/catalogue.mjs propose <url>   duplicate check and skeleton for a new tool
//   node scripts/catalogue.mjs diff            what publishing would change on the site
//   node scripts/catalogue.mjs published       record that the current catalogue is live
//   node scripts/catalogue.mjs help            every option
//
// catalogue/RECHECK.md explains the recheck loop.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { catalogueDiff, isEmpty, PUBLISHED_FILE, renderDiff } from "./catalogue/diff.mjs";
import { createFetcher } from "./catalogue/fetcher.mjs";
import { propose } from "./catalogue/propose.mjs";
import {
  buildQueue,
  DEFAULT_OVERDUE_DAYS,
  daysBetween,
  FINDINGS,
  freshness,
  openFindings,
  readJson,
  renderReport,
  runRecheck,
  todayIso,
  writeJson
} from "./catalogue/recheck.mjs";

// Paths come from this file's place in the repository, so the script works from any folder.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(repo, "catalogue");
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

// A mistake by the person running the command: shown without a stack trace, exit code 2.
class UsageError extends Error {}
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

const RECHECK_FINDINGS = Object.keys(FINDINGS);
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
  const data = path.join(repo, "prisma", "data");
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
  // A mistyped slice would otherwise check nothing and report success.
  if (only && !slices.has(only)) throw new UsageError(`Unknown slice: ${only}. Run "next 100" to list them.`);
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

  // Ignores in the recheck must name a real tool and finding, or they silently rot.
  const toolSlugs = new Set(tools.map(({ slug }) => slug));
  const ignoreFile = path.join(root, "recheck", "ignore.json");
  let ignores = [];
  try {
    ignores = JSON.parse(readFileSync(ignoreFile, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") errors.push(`recheck/ignore.json: ${error.message}`);
  }
  if (!Array.isArray(ignores)) {
    errors.push("recheck/ignore.json: must be a list ([]) of ignore entries");
    ignores = [];
  }
  // The recheck memory must parse, or the next status, report or recheck fails.
  const stateFile = path.join(root, "recheck", "state.json");
  if (existsSync(stateFile)) {
    try {
      const state = JSON.parse(readFileSync(stateFile, "utf8"));
      if (!state || typeof state !== "object" || typeof state.tools !== "object" || state.tools === null) {
        errors.push("recheck/state.json: must be an object with a tools object");
      }
    } catch (error) {
      errors.push(`recheck/state.json: ${error.message}`);
    }
  }
  for (const [index, item] of ignores.entries()) {
    const where = `recheck/ignore.json entry ${index + 1}`;
    if (only) continue;
    if (!toolSlugs.has(item.slug)) errors.push(`${where}: unknown tool ${item.slug}`);
    if (!RECHECK_FINDINGS.includes(item?.finding)) errors.push(`${where}: unknown finding ${item.finding}`);
    if (typeof item.reason !== "string" || item.reason.trim().length < 20) errors.push(`${where}: needs a reason of 20 or more characters`);
    if (!isIsoDate(item.until)) errors.push(`${where}: bad until date`);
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

// ---------------------------------------------------------------------------------------
// Keeping the live catalogue fresh. See catalogue/RECHECK.md.

function options(spec) {
  return parseArgs({ args: process.argv.slice(3), options: spec, allowPositionals: true, strict: true });
}
/** A real calendar date written YYYY-MM-DD (so 2026-02-30 is refused). */
function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
// CATALOGUE_TODAY pins the date, for tests and for replaying a run.
function today() {
  const pinned = process.env.CATALOGUE_TODAY;
  if (pinned === undefined || pinned === "") return todayIso();
  if (!isIsoDate(pinned)) throw new UsageError(`CATALOGUE_TODAY must be a date written YYYY-MM-DD (is "${pinned}")`);
  return pinned;
}
function wholeNumber(value, label, min, max) {
  const number = /^\d+$/.test(String(value).trim()) ? Number(value) : NaN;
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new UsageError(`${label} must be a whole number from ${min} to ${max} (is "${value}")`);
  }
  return number;
}
const positiveInteger = (value, label, max = 10_000) => wholeNumber(value, label, 1, max);

const recheckDir = path.join(root, "recheck");
const recheckFiles = {
  state: path.join(recheckDir, "state.json"),
  queue: path.join(recheckDir, "queue.json"),
  report: path.join(recheckDir, "REPORT.md"),
  ignore: path.join(recheckDir, "ignore.json")
};
const readIgnores = () => readJson(recheckFiles.ignore, []);

function recheckSummary() {
  const state = readJson(recheckFiles.state, { tools: {} });
  const open = openFindings(state, readIgnores(), today(), tools).filter(({ severity }) => severity !== "info");
  const fresh = freshness(tools, today());
  return (
    `Freshness: median ${fresh.medianDays} days since verified, oldest ${fresh.oldestDays}, ` +
    `${fresh.overdue} over ${fresh.overdueDays} days. Recheck: ${Object.keys(state.tools ?? {}).length} read` +
    `${state.lastRun ? ` (last run ${state.lastRun})` : ""}, ${new Set(open.map(({ slug }) => slug)).size} flagged.`
  );
}

async function recheckCommand() {
  const { values } = options({
    limit: { type: "string", default: "150" },
    tools: { type: "string" },
    all: { type: "boolean", default: false },
    concurrency: { type: "string", default: "6" },
    "overdue-days": { type: "string", default: String(DEFAULT_OVERDUE_DAYS) },
    "dry-run": { type: "boolean", default: false },
    quiet: { type: "boolean", default: false }
  });
  const date = today();
  const limit = positiveInteger(values.limit, "--limit");
  const overdueDays = positiveInteger(values["overdue-days"], "--overdue-days");
  const fetcher = createFetcher({ concurrency: positiveInteger(values.concurrency, "--concurrency", 16) });
  const previous = readJson(recheckFiles.state, { version: 1, tools: {} });
  const ignores = readIgnores();
  const slugs = values.tools?.split(",").map((slug) => slug.trim()).filter(Boolean);
  // An empty list must not fall through to a full run of 150 sites.
  if (values.tools !== undefined && slugs.length === 0) throw new UsageError("--tools needs at least one tool slug");

  const started = Date.now();
  const { state, stats } = await runRecheck({
    tools,
    state: previous,
    fetcher,
    today: date,
    limit,
    slugs,
    all: values.all,
    onProgress: ({ finished: done, total }) => {
      if (!values.quiet && (done % 25 === 0 || done === total)) console.error(`  ${done}/${total} tools read`);
    }
  });
  const report = renderReport({ tools, state, ignores, today: date, stats, overdueDays });
  const queue = buildQueue(tools, state, ignores, date, { overdueDays });

  if (values["dry-run"]) {
    console.log(report);
  } else {
    writeJson(recheckFiles.state, state);
    writeJson(recheckFiles.queue, queue);
    writeFileSync(recheckFiles.report, `${report}\n`);
    if (!existsSync(recheckFiles.ignore)) writeJson(recheckFiles.ignore, []);
  }
  const flagged = queue.items.filter((item) => item.reason === "flagged").length;
  console.log(
    `Read ${stats.pages} pages for ${stats.tools} tools in ${Math.round((Date.now() - started) / 1000)} s. ` +
      `${flagged} tools flagged, ${queue.items.length - flagged} overdue in the queue.` +
      (values["dry-run"] ? " Dry run: nothing written." : " Wrote catalogue/recheck/.")
  );
}

// Rebuilds the queue and report from what the last run read, without reading any page:
// for after verification, so findings already handled drop out.
function reportCommand() {
  const { values } = options({ "overdue-days": { type: "string", default: String(DEFAULT_OVERDUE_DAYS) } });
  const overdueDays = positiveInteger(values["overdue-days"], "--overdue-days");
  const state = readJson(recheckFiles.state, null);
  if (!state) throw new Error("No catalogue/recheck/state.json yet: run recheck first.");
  const known = new Set(tools.map(({ slug }) => slug));
  for (const slug of Object.keys(state.tools ?? {})) if (!known.has(slug)) delete state.tools[slug];
  const ignores = readIgnores();
  const date = today();
  const queue = buildQueue(tools, state, ignores, date, { overdueDays });
  writeJson(recheckFiles.state, state);
  writeJson(recheckFiles.queue, queue);
  writeFileSync(recheckFiles.report, `${renderReport({ tools, state, ignores, today: date, overdueDays })}\n`);
  const flagged = queue.items.filter((item) => item.reason === "flagged").length;
  console.log(`Rebuilt the report: ${flagged} tools still flagged.`);
}

function staleCommand() {
  const { values } = options({ days: { type: "string", default: "0" }, json: { type: "boolean", default: false } });
  const days = wholeNumber(values.days, "--days", 0, 100_000);
  const date = today();
  const rowsByAge = tools
    .map((tool) => ({ slug: tool.slug, slice: tool.slice, checkedAt: tool.checkedAt, ageDays: daysBetween(tool.checkedAt, date) }))
    .filter((row) => row.ageDays >= days)
    .sort((a, b) => b.ageDays - a.ageDays || a.slug.localeCompare(b.slug));
  if (values.json) return console.log(JSON.stringify(rowsByAge, null, 1));
  for (const row of rowsByAge) console.log(`${String(row.ageDays).padStart(4)} days  ${row.checkedAt}  ${row.slug.padEnd(36)} ${row.slice}`);
  console.log(`\n${rowsByAge.length} of ${tools.length} tools last verified ${days} or more days ago.`);
}

function ignoreCommand() {
  const { values, positionals } = options({ days: { type: "string", default: "90" }, url: { type: "string" } });
  const [slug, finding, ...words] = positionals;
  const reason = words.join(" ").trim();
  if (!slug || !finding || !reason) throw new UsageError('Usage: ignore <slug> <finding> <reason...> [--days 90] [--url <page>]');
  if (!tools.some((tool) => tool.slug === slug)) throw new UsageError(`Unknown tool: ${slug}`);
  // Own keys only: "toString" or "constructor" are not findings.
  if (!Object.hasOwn(FINDINGS, finding)) throw new UsageError(`Unknown finding: ${finding}. One of: ${Object.keys(FINDINGS).join(", ")}`);
  if (reason.length < 20) throw new UsageError("Say why in 20 characters or more, so the next person can judge it.");
  const days = positiveInteger(values.days, "--days", 365);
  const until = new Date(Date.parse(today()) + days * 86_400_000).toISOString().slice(0, 10);
  const entries = readIgnores().filter((item) => !(item.slug === slug && item.finding === finding && (item.url ?? null) === (values.url ?? null)));
  entries.push({ slug, finding, ...(values.url ? { url: values.url } : {}), reason, until, added: today() });
  entries.sort((a, b) => a.slug.localeCompare(b.slug) || a.finding.localeCompare(b.finding));
  writeJson(recheckFiles.ignore, entries);
  console.log(`Ignoring ${finding} on ${slug} until ${until}.`);
}

function proposeCommand() {
  const { values, positionals } = options({ name: { type: "string" } });
  if (!positionals[0]) throw new UsageError('Usage: propose <https://tool-address> [--name "Tool name"]');
  const result = propose({ url: positionals[0], name: values.name, tools, rejected, today: today() });
  console.log(JSON.stringify(result, null, 1));
  if (result.blocking) process.exitCode = 1;
}

function diffCommand() {
  const { values } = options({ from: { type: "string" }, json: { type: "boolean", default: false } });
  const diff = catalogueDiff({ cwd: repo, from: values.from });
  console.log(values.json ? JSON.stringify({ ...diff, empty: isEmpty(diff) }, null, 1) : renderDiff(diff));
}

function publishedCommand() {
  const { values } = options({ commit: { type: "string" }, date: { type: "string" } });
  let commit;
  try {
    commit = git("rev-parse", "--verify", `${values.commit ?? "HEAD"}^{commit}`).trim();
  } catch {
    throw new UsageError(`No such commit: ${values.commit}`);
  }
  const head = git("rev-parse", "HEAD").trim();
  // The working tree only describes the published catalogue if that commit is checked out
  // and nothing in the catalogue has changed since.
  if (commit === head) {
    const dirty = git("status", "--porcelain", "--", "catalogue/tools", "catalogue/rejected", "catalogue/slices", "catalogue/taxonomy.json").trim();
    if (dirty) throw new UsageError("Catalogue files have uncommitted changes, so no commit matches what was published. Commit first.");
  }
  const publishedAt = values.date ?? today();
  if (!isIsoDate(publishedAt)) throw new UsageError("--date must be a real date written YYYY-MM-DD");
  // Count the files in the published commit, not in whatever is checked out now.
  const count = (folder) =>
    git("ls-tree", "--name-only", `${commit}:catalogue/${folder}`)
      .split("\n")
      .filter((name) => name.endsWith(".json")).length;
  writeJson(path.join(repo, PUBLISHED_FILE), { commit, publishedAt, tools: count("tools"), rejected: count("rejected") });
  console.log(`Recorded ${commit.slice(0, 7)} as published on ${publishedAt}. Commit ${PUBLISHED_FILE}.`);
}

const HELP = `Usage: node scripts/catalogue.mjs <command> [options]

Research
  status                      progress per slice, freshness and recheck summary
  next [n]                    the next n unfinished slices
  brief <slice>               everything a researcher needs for one slice
  check [slice]               validate the files; exit code 1 on problems

Keeping it fresh (catalogue/RECHECK.md)
  recheck                     read vendor pages again; write catalogue/recheck/
    --limit <n>               tools to read this run (default 150)
    --tools <a,b>             only these tools
    --all                     every tool
    --concurrency <n>         pages read at once across sites (default 6)
    --overdue-days <n>        when a verification counts as overdue (default ${DEFAULT_OVERDUE_DAYS})
    --dry-run                 print the report, write nothing
    --quiet                   no progress lines
  report [--overdue-days n]   rebuild queue and report from the last run, reading nothing
  stale [--days n] [--json]   tools by how long ago they were verified (default: all)
  ignore <slug> <finding> <reason...> [--days 90] [--url <page>]
                              silence a finding that is not a problem
  propose <url> [--name "X"]  duplicate check and record skeleton; exit 1 if listed

Publishing (catalogue/GO_LIVE.md)
  diff [--from <ref>] [--json]  what publishing would change since ${PUBLISHED_FILE}
  published [--commit <sha>] [--date YYYY-MM-DD]
                              record the commit now live`;

// ---------------------------------------------------------------------------------------
// Commands. Last, so every declaration above is ready.

const [command = "status", argument] = process.argv.slice(2);
const rows = taxonomy.slices.map(progress);
// Only check reports unreadable files as its result; every other command would quietly
// work on a catalogue missing them (and report would drop their recheck memory).
const READS_ONLY_HELP = new Set(["check", "help", "--help", "-h"]);

async function main() {
  if (errors.length && !READS_ONLY_HELP.has(command)) {
    throw new Error(`Some catalogue files could not be read:\n${errors.join("\n")}\nFix them (run "check") and try again.`);
  }

  if (command === "status") {
    for (const row of rows) {
      const state = row.done ? "done   " : row.accepted ? "partial" : "todo   ";
      console.log(`${state} ${row.id.padEnd(30)} ${String(row.accepted).padStart(3)}/${row.target}  to re-vet: ${row.toVet.length}`);
    }
    console.log(`\n${tools.length} accepted, ${rejected.length} rejected, ${finishedIds.size}/${rows.length} slices done.`);
    console.log(recheckSummary());
  } else if (command === "next") {
    const count = argument === undefined ? 8 : positiveInteger(argument, "next <n>", 1000);
    console.log(rows.filter((row) => !row.done).slice(0, count).map((row) => row.id).join("\n"));
  } else if (command === "brief") {
    const row = rows.find(({ id }) => id === argument);
    if (!row) throw new UsageError(`Unknown slice: ${argument}`);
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
  } else if (command === "recheck") {
    await recheckCommand();
  } else if (command === "report") {
    reportCommand();
  } else if (command === "stale") {
    staleCommand();
  } else if (command === "ignore") {
    ignoreCommand();
  } else if (command === "propose") {
    proposeCommand();
  } else if (command === "diff") {
    diffCommand();
  } else if (command === "published") {
    publishedCommand();
  } else if (command === "help" || command === "--help" || command === "-h") {
    console.log(HELP);
  } else {
    console.error(`Unknown command: ${command}\n\n${HELP}`);
    process.exitCode = 2;
  }
}

try {
  await main();
} catch (error) {
  const usage = error instanceof UsageError || String(error?.code ?? "").startsWith("ERR_PARSE_ARGS");
  console.error(`${error.message}${usage ? '\nRun "node scripts/catalogue.mjs help" for every option.' : ""}`);
  process.exitCode = usage ? 2 : 1;
}
