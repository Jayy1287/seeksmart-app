// What publishing the catalogue would change on the live site, worked out from git alone.
//
// catalogue/PUBLISHED records the commit whose catalogue files are in production. The diff
// compares that commit with the files on disk, so it needs no database access and works the
// same on a laptop, in CI and in a pull request.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const PUBLISHED_FILE = "catalogue/PUBLISHED.json";
const WATCHED = ["catalogue/tools", "catalogue/rejected", "catalogue/slices", "catalogue/taxonomy.json"];

const git = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

export function readPublished(cwd) {
  const file = path.join(cwd, PUBLISHED_FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

function resolveCommit(cwd, ref) {
  try {
    return git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).trim();
  } catch {
    throw new Error(
      `Commit ${ref} is not in this clone. In CI, check out with fetch-depth: 0; locally, run git fetch.`
    );
  }
}

/** Every catalogue file that differs between `ref` and the working tree, new files included. */
function changedFiles(cwd, ref) {
  const tracked = git(cwd, ["diff", "--name-status", "--no-renames", ref, "--", ...WATCHED])
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [status, file] = line.split("\t");
      return { status: status[0], file };
    });
  const untracked = git(cwd, ["ls-files", "--others", "--exclude-standard", "--", ...WATCHED])
    .split("\n")
    .filter(Boolean)
    .map((file) => ({ status: "A", file }));
  return [...tracked, ...untracked].filter(({ file }) => file.endsWith(".json"));
}

const readOld = (cwd, ref, file) => JSON.parse(git(cwd, ["show", `${ref}:${file}`]));
const readNew = (cwd, file) => JSON.parse(readFileSync(path.join(cwd, file), "utf8"));
// Compared with keys sorted, so reordering keys inside an object is not a change.
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]))
      : value;
const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const count = (items, word) => `${items.length} ${word}${items.length === 1 ? "" : "s"}`;

/** Field-level differences between two versions of one tool record. */
export function toolChanges(before, after) {
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => key !== "useCases" && !same(before[key], after[key]))
    .sort();
  const fits = [];
  const oldFits = new Map((before.useCases ?? []).map((fit) => [fit.slug, fit]));
  const newFits = new Map((after.useCases ?? []).map((fit) => [fit.slug, fit]));
  for (const [slug, fit] of newFits) {
    const old = oldFits.get(slug);
    if (!old) fits.push(`${slug} added (${fit.fitScore})`);
    else if (old.fitScore !== fit.fitScore) fits.push(`${slug} ${old.fitScore} -> ${fit.fitScore}`);
    else if (!same(old, fit)) fits.push(`${slug} text`);
  }
  for (const slug of oldFits.keys()) if (!newFits.has(slug)) fits.push(`${slug} removed`);
  return { fields, fits };
}

/** The catalogue changes since `from` (default: the published commit). */
export function catalogueDiff({ cwd = process.cwd(), from } = {}) {
  const published = readPublished(cwd);
  const ref = from ?? published?.commit;
  if (!ref) throw new Error(`No ${PUBLISHED_FILE} and no --from given.`);
  const commit = resolveCommit(cwd, ref);
  const result = {
    from: { ref, commit, publishedAt: from ? null : published?.publishedAt ?? null },
    added: [],
    removed: [],
    changed: [],
    rejected: [],
    slices: [],
    taxonomy: false
  };

  for (const { status, file } of changedFiles(cwd, commit)) {
    const slug = path.basename(file, ".json");
    if (file === "catalogue/taxonomy.json") result.taxonomy = true;
    else if (file.startsWith("catalogue/tools/")) {
      if (status === "A") result.added.push({ slug, name: readNew(cwd, file).name });
      else if (status === "D") result.removed.push({ slug, name: readOld(cwd, commit, file).name });
      else {
        const change = toolChanges(readOld(cwd, commit, file), readNew(cwd, file));
        if (change.fields.length || change.fits.length) result.changed.push({ slug, name: readNew(cwd, file).name, ...change });
      }
    } else if (file.startsWith("catalogue/rejected/")) result.rejected.push({ slug, status });
    else if (file.startsWith("catalogue/slices/")) result.slices.push({ slug, status });
  }
  for (const list of [result.added, result.removed, result.changed, result.rejected, result.slices]) {
    list.sort((a, b) => a.slug.localeCompare(b.slug));
  }
  const rejectedNow = new Set(result.rejected.filter(({ status }) => status !== "D").map(({ slug }) => slug));
  for (const tool of result.removed) tool.nowRejected = rejectedNow.has(tool.slug);
  return result;
}

export const isEmpty = (diff) =>
  !diff.added.length && !diff.removed.length && !diff.changed.length && !diff.rejected.length && !diff.slices.length && !diff.taxonomy;

const names = (items, limit = 30) =>
  items.slice(0, limit).map(({ name, slug }) => name ?? slug).join(", ") + (items.length > limit ? `, and ${items.length - limit} more` : "");

/** The diff in Markdown, for the terminal and for pull requests. */
export function renderDiff(diff) {
  const since = diff.from.publishedAt
    ? `the catalogue published on ${diff.from.publishedAt} (${diff.from.commit.slice(0, 7)})`
    : `${diff.from.ref} (${diff.from.commit.slice(0, 7)})`;
  const lines = ["## What publishing would change", "", `Compared with ${since}.`, ""];
  if (isEmpty(diff)) return [...lines, "Nothing: the catalogue files match.", ""].join("\n");
  if (diff.added.length) lines.push(`- ${count(diff.added, "tool")} added: ${names(diff.added)}`);
  const archived = diff.removed.filter((tool) => tool.nowRejected);
  const orphaned = diff.removed.filter((tool) => !tool.nowRejected);
  if (archived.length) {
    lines.push(`- ${count(archived, "tool")} taken off and archived, so old links lead to their category: ${names(archived)}`);
  }
  if (orphaned.length) {
    lines.push(
      `- **${count(orphaned, "tool file")} deleted without a rejected record: the loader only archives rejected tools, so these would stay live.** Add \`catalogue/rejected/<slug>.json\` for: ${names(orphaned)}`
    );
  }
  if (diff.changed.length) {
    lines.push(`- ${count(diff.changed, "tool")} changed:`);
    for (const tool of diff.changed.slice(0, 60)) {
      const parts = [tool.fields.join(", "), tool.fits.length ? `fits: ${tool.fits.join("; ")}` : ""].filter(Boolean);
      lines.push(`  - ${tool.name}: ${parts.join("; ")}`);
    }
    if (diff.changed.length > 60) lines.push(`  - and ${diff.changed.length - 60} more`);
  }
  if (diff.rejected.length) lines.push(`- ${count(diff.rejected, "rejected record")} added or changed`);
  if (diff.slices.length) lines.push(`- Slice files changed: ${diff.slices.map(({ slug }) => slug).join(", ")}`);
  if (diff.taxonomy) lines.push("- `taxonomy.json` changed: use cases, industries or regions may move. Rehearse the publish first.");
  lines.push("", "Publish with `scripts/publish-catalogue.sh` as `catalogue/GO_LIVE.md` step 5 describes; it records the new commit in `catalogue/PUBLISHED.json`.", "");
  return lines.join("\n");
}
