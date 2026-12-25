// The catalogue recheck: read every tool's own pages again, notice what looks different
// from the record, and queue those tools for a person or agent to verify.
//
// The machine only flags. It never edits a tool record and never moves `checkedAt`,
// because reading a page with a script is not the verification catalogue/STANDARD.md asks
// for. What it remembers between runs lives in catalogue/recheck/state.json.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { extractAmounts, htmlToText, looksLikePricingUrl, pageTitle, shutdownNotice, siteIdentity } from "./web.mjs";

export const SEVERITIES = ["error", "warning", "info"];
export const FINDINGS = {
  "website-unreachable": "The tool's own website does not answer: renamed, sold or closed?",
  "website-moved": "The website now redirects to another domain: renamed or acquired?",
  "website-error": "The website has failed on several runs in a row (server errors, certificate, timeouts)",
  "shutdown-notice": "The website announces that the product is closing",
  "source-unreachable": "A source page no longer exists",
  "price-not-found": "The price page shows prices, but none of those in the pricing note",
  "price-changed": "The price page shows different prices from when the tool was last verified",
  unreadable: "The site refused automated readers or asked them to stay out"
};
export const DEFAULT_OVERDUE_DAYS = 180;
// Runs in a row a website must fail before it is flagged: one bad night is normal.
const ERROR_RUNS = 3;

const DAY = 86_400_000;
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
export const todayIso = (date = new Date()) => date.toISOString().slice(0, 10);
const rank = (severity) => SEVERITIES.indexOf(severity);
const unique = (values) => [...new Set(values)];

/** The tools this run reads: open findings first, then those read least recently. */
export function selectTools(tools, state, { limit = 150, slugs = null, all = false } = {}) {
  if (slugs?.length) {
    const wanted = new Set(slugs);
    const chosen = tools.filter((tool) => wanted.has(tool.slug));
    const missing = slugs.filter((slug) => !chosen.some((tool) => tool.slug === slug));
    if (missing.length) throw new Error(`Unknown tool: ${missing.join(", ")}`);
    return chosen;
  }
  const entry = (tool) => state.tools?.[tool.slug];
  const flagged = tools.filter((tool) => entry(tool)?.findings?.some((finding) => finding.severity !== "info"));
  const rest = [...tools].sort(
    (a, b) =>
      (entry(a)?.lastRun ?? "").localeCompare(entry(b)?.lastRun ?? "") ||
      a.checkedAt.localeCompare(b.checkedAt) ||
      a.slug.localeCompare(b.slug)
  );
  if (all) return rest;
  // Flagged tools are read again each run so a fix shows up, but they may not crowd out
  // the routine rotation.
  const chosen = unique([...flagged.slice(0, Math.ceil(limit / 3)), ...rest]);
  return chosen.slice(0, limit);
}

/** Every page a tool's record points at: its website, then its sources. */
export const toolUrls = (tool) => unique([tool.websiteUrl, ...(tool.sources ?? [])]);

/**
 * Compares one tool's record with what its pages say now. `results` maps each address to
 * a fetcher result; `previous` is what the last run remembered. Returns what to remember
 * and what to report.
 */
export function inspectTool(tool, results, previous = {}, { today }) {
  const findings = [];
  const urls = {};
  const pool = new Set();
  const pricePages = [];

  for (const url of toolUrls(tool)) {
    const result = results.get(url) ?? { outcome: "error", detail: "not read" };
    const remembered = previous.urls?.[url];
    const entry = { outcome: result.outcome };
    if (result.status) entry.status = result.status;
    if (result.finalUrl && result.finalUrl !== url) entry.final = result.finalUrl;

    if (result.outcome === "ok" && result.text) {
      const amounts = extractAmounts(htmlText(result));
      amounts.forEach((amount) => pool.add(amount));
      if (looksLikePricingUrl(url) || looksLikePricingUrl(entry.final ?? "")) {
        entry.prices = amounts;
        if (amounts.length) pricePages.push({ url, amounts });
        // The baseline is the page as it stood after the tool was last verified. It is
        // replaced only when someone verifies the tool again and moves `checkedAt`.
        const kept = remembered?.baseline;
        if (kept && kept.since >= tool.checkedAt) {
          entry.baseline = kept;
          if (amounts.length && kept.prices.length) {
            const added = amounts.filter((amount) => !kept.prices.includes(amount));
            const removed = kept.prices.filter((amount) => !amounts.includes(amount));
            if (added.length || removed.length) {
              findings.push({
                key: "price-changed",
                severity: "warning",
                url,
                message: [
                  added.length && `now also shows ${list(added)}`,
                  removed.length && `no longer shows ${list(removed)}`
                ]
                  .filter(Boolean)
                  .join("; ") + ` (compared with ${kept.since})`
              });
            }
          }
        } else if (amounts.length) {
          entry.baseline = { prices: amounts, since: today };
        }
      }
    } else if (remembered?.baseline) {
      entry.baseline = remembered.baseline;
    }
    // Remember only what a later run needs: price pages and pages that failed.
    if (entry.prices || entry.baseline || entry.outcome !== "ok") {
      if (entry.status === 200) delete entry.status;
      urls[url] = entry;
    }
  }

  // The website itself.
  const site = results.get(tool.websiteUrl) ?? { outcome: "error" };
  // A run that could not tell (an error, a refusal) neither extends nor breaks a streak of
  // "not found"; only a page that answers does.
  const deadStreak =
    site.outcome === "dead" ? (previous.deadStreak ?? 0) + 1 : site.outcome === "ok" ? 0 : (previous.deadStreak ?? 0);
  const errorStreak = site.outcome === "error" ? (previous.errorStreak ?? 0) + 1 : 0;
  if (errorStreak >= ERROR_RUNS) {
    findings.push({
      key: "website-error",
      severity: "warning",
      url: tool.websiteUrl,
      message: `${site.detail ?? "failed"}; seen on ${errorStreak} runs in a row`
    });
  }
  if (site.outcome === "dead") {
    findings.push({
      key: "website-unreachable",
      severity: deadStreak >= 2 ? "error" : "warning",
      url: tool.websiteUrl,
      message: `${site.detail ?? "not found"}; seen on ${deadStreak} run${deadStreak === 1 ? "" : "s"} in a row`
    });
  } else if (site.outcome === "ok") {
    const from = siteIdentity(new URL(tool.websiteUrl).hostname);
    const to = site.finalUrl ? siteIdentity(new URL(site.finalUrl).hostname) : from;
    if (from !== to) {
      const title = site.text ? pageTitle(site.text) : null;
      findings.push({
        key: "website-moved",
        severity: "warning",
        url: tool.websiteUrl,
        message: `now leads to ${site.finalUrl}${title ? ` ("${title}")` : ""}`
      });
    }
    const notice = site.text ? shutdownNotice(htmlText(site), tool.name) : null;
    if (notice) findings.push({ key: "shutdown-notice", severity: "warning", url: tool.websiteUrl, message: `"${notice}"` });
  } else if (site.outcome === "blocked" || site.outcome === "robots") {
    findings.push({ key: "unreadable", severity: "info", url: tool.websiteUrl, message: site.detail ?? site.outcome });
  }

  // Sources that have gone.
  for (const url of tool.sources ?? []) {
    if (url === tool.websiteUrl) continue;
    const result = results.get(url);
    if (result?.outcome === "dead") {
      findings.push({ key: "source-unreachable", severity: "warning", url, message: result.detail ?? "not found" });
    }
  }

  // Prices: only judged when a price page was read and shows prices at all. Many price
  // pages draw their prices with JavaScript; those show none and are left alone.
  const noted = extractAmounts(tool.pricingNote ?? "");
  if (noted.length && pricePages.length && !noted.some((amount) => pool.has(amount))) {
    findings.push({
      key: "price-not-found",
      severity: "warning",
      url: pricePages[0].url,
      message: `note mentions ${list(noted)}; the page shows ${list(pricePages[0].amounts)}`
    });
  }

  findings.sort((a, b) => rank(a.severity) - rank(b.severity) || a.key.localeCompare(b.key));
  return {
    entry: { lastRun: today, ...(deadStreak ? { deadStreak } : {}), ...(errorStreak ? { errorStreak } : {}), urls, findings },
    findings
  };
}

// The fetcher hands back raw HTML; text is worked out once per page and kept on it.
function htmlText(result) {
  if (result.plain === undefined) {
    result.plain = /html|xml/i.test(result.contentType || "text/html") ? htmlToText(result.text) : result.text;
  }
  return result.plain;
}

const list = (amounts) => (amounts.length > 6 ? `${amounts.slice(0, 6).join(", ")} and ${amounts.length - 6} more` : amounts.join(", "));

/** Reads the chosen tools and returns the new state. Network work goes through `fetcher`. */
export async function runRecheck({ tools, state, fetcher, today, onProgress = () => {}, ...selection }) {
  const chosen = selectTools(tools, state, selection);
  const stats = { tools: chosen.length, pages: 0, outcomes: {} };
  const next = { version: 1, lastRun: today, lastRunStats: stats, tools: { ...(state.tools ?? {}) } };
  let finished = 0;

  await Promise.all(
    chosen.map(async (tool) => {
      const urls = toolUrls(tool);
      const fetched = await Promise.all(urls.map((url) => fetcher.get(url)));
      const results = new Map(fetched.map((result) => [result.url, result]));
      for (const result of fetched) {
        stats.pages += 1;
        stats.outcomes[result.outcome] = (stats.outcomes[result.outcome] ?? 0) + 1;
      }
      next.tools[tool.slug] = inspectTool(tool, results, state.tools?.[tool.slug], { today }).entry;
      finished += 1;
      onProgress({ finished, total: chosen.length, tool });
    })
  );

  // Forget tools that have left the catalogue.
  const known = new Set(tools.map((tool) => tool.slug));
  for (const slug of Object.keys(next.tools)) if (!known.has(slug)) delete next.tools[slug];
  return { state: next, stats, chosen };
}

/** An ignore entry silences one finding on one tool until its date. */
export function isIgnored(ignores, slug, finding, today) {
  return ignores.some(
    (item) => item.slug === slug && item.finding === finding.key && (!item.url || item.url === finding.url) && item.until >= today
  );
}

/**
 * Findings still open, worst first. A finding is closed by an ignore, or by a verification
 * on or after the read that raised it (the tool's `checkedAt` has caught up), and it goes
 * with its tool when the tool leaves the catalogue.
 */
export function openFindings(state, ignores, today, tools = null) {
  const bySlug = tools ? new Map(tools.map((tool) => [tool.slug, tool])) : null;
  return Object.entries(state.tools ?? {})
    .filter(([slug, entry]) => !bySlug || (bySlug.has(slug) && bySlug.get(slug).checkedAt < entry.lastRun))
    .flatMap(([slug, entry]) => (entry.findings ?? []).map((finding) => ({ slug, ...finding })))
    .filter((finding) => !isIgnored(ignores, finding.slug, finding, today))
    .sort((a, b) => rank(a.severity) - rank(b.severity) || a.slug.localeCompare(b.slug) || a.key.localeCompare(b.key));
}

/**
 * What to verify next, in order: tools with errors, then warnings, then tools whose last
 * verification is older than `overdueDays`. An agent or person takes the top of the list.
 */
export function buildQueue(tools, state, ignores, today, { overdueDays = DEFAULT_OVERDUE_DAYS, overdueLimit = 50 } = {}) {
  const bySlug = new Map(tools.map((tool) => [tool.slug, tool]));
  const flagged = new Map();
  for (const finding of openFindings(state, ignores, today, tools)) {
    if (finding.severity === "info") continue;
    const { slug, ...rest } = finding;
    if (!flagged.has(slug)) flagged.set(slug, []);
    flagged.get(slug).push(rest);
  }
  const items = [...flagged.entries()]
    .map(([slug, findings]) => ({
      slug,
      file: `catalogue/tools/${slug}.json`,
      reason: "flagged",
      checkedAt: bySlug.get(slug).checkedAt,
      findings
    }))
    .sort((a, b) => rank(a.findings[0].severity) - rank(b.findings[0].severity) || a.checkedAt.localeCompare(b.checkedAt));
  const overdue = tools
    .filter((tool) => !flagged.has(tool.slug) && daysBetween(tool.checkedAt, today) >= overdueDays)
    .sort((a, b) => a.checkedAt.localeCompare(b.checkedAt) || a.slug.localeCompare(b.slug))
    .slice(0, overdueLimit)
    .map((tool) => ({ slug: tool.slug, file: `catalogue/tools/${tool.slug}.json`, reason: "overdue", checkedAt: tool.checkedAt, findings: [] }));
  return { generated: today, overdueDays, items: [...items, ...overdue] };
}

/** How old the catalogue's verification dates are. */
export function freshness(tools, today, overdueDays = DEFAULT_OVERDUE_DAYS) {
  const ages = tools.map((tool) => daysBetween(tool.checkedAt, today)).sort((a, b) => a - b);
  return {
    medianDays: ages.length ? ages[Math.floor(ages.length / 2)] : 0,
    oldestDays: ages.at(-1) ?? 0,
    overdue: ages.filter((age) => age >= overdueDays).length,
    overdueDays
  };
}

const cell = (text) => String(text).replace(/\|/g, "\\|").replace(/\s+/g, " ").slice(0, 300);

/** The Markdown report, also used as the pull request description. */
export function renderReport({ tools, state, ignores, today, stats = null, overdueDays = DEFAULT_OVERDUE_DAYS, rowLimit = 150 }) {
  const names = new Map(tools.map((tool) => [tool.slug, tool.name]));
  const open = openFindings(state, ignores, today, tools);
  const attention = open.filter((finding) => finding.severity !== "info");
  const unreadable = unique(open.filter((finding) => finding.key === "unreadable").map(({ slug }) => slug));
  const fresh = freshness(tools, today, overdueDays);
  const read = Object.keys(state.tools ?? {}).length;
  const lines = [`# Catalogue recheck, ${today}`, ""];

  stats ??= state.lastRunStats;
  if (stats) {
    const outcomes = Object.entries(stats.outcomes)
      .sort()
      .map(([outcome, count]) => `${count} ${outcome}`)
      .join(", ");
    const when = state.lastRun ? ` on ${state.lastRun}` : "";
    lines.push(`The last run${when} read ${stats.pages} pages for ${stats.tools} tools (${outcomes || "nothing read"}).`);
  }
  lines.push(
    `Across the catalogue, ${read} of ${tools.length} tools have been read at least once. ` +
      `${unique(attention.map(({ slug }) => slug)).length} need attention, ${unreadable.length} could not be read automatically, ` +
      `and ${fresh.overdue} were last verified more than ${overdueDays} days ago (median age ${fresh.medianDays} days).`,
    "",
    "Nothing here changes a listing by itself. Each finding is a reason to look, not a verdict: " +
      "verify on the vendor's pages as `catalogue/STANDARD.md` describes, following `catalogue/RECHECK.md`.",
    ""
  );

  lines.push("## Needs attention", "");
  if (!attention.length) lines.push("Nothing flagged.", "");
  else {
    lines.push("| Tool | Severity | Finding | Detail |", "|---|---|---|---|");
    for (const finding of attention.slice(0, rowLimit)) {
      const page = finding.url ? ` [page](${finding.url})` : "";
      lines.push(
        `| [${cell(names.get(finding.slug) ?? finding.slug)}](../tools/${finding.slug}.json) | ${finding.severity} | ${finding.key} | ${cell(finding.message)}${page} |`
      );
    }
    if (attention.length > rowLimit) lines.push("", `And ${attention.length - rowLimit} more in \`catalogue/recheck/queue.json\`.`);
    lines.push("");
  }

  lines.push("## Could not be read automatically", "");
  lines.push(
    unreadable.length
      ? `${unreadable.length} tools: their sites refuse automated readers or ask them to stay out, and the recheck respects that. ` +
          `Verify these by hand when they fall due: ${unreadable.slice(0, 40).join(", ")}${unreadable.length > 40 ? ", and more" : ""}.`
      : "None.",
    ""
  );

  const active = ignores.filter((item) => item.until >= today);
  const expired = ignores.filter((item) => item.until < today);
  if (active.length || expired.length) {
    lines.push("## Ignored", "");
    for (const item of active) lines.push(`- ${item.slug}: ${item.finding} until ${item.until}. ${item.reason}`);
    for (const item of expired) lines.push(`- ${item.slug}: ${item.finding} expired on ${item.until}; shown again if it recurs. Remove the entry once settled.`);
    lines.push("");
  }
  return lines.join("\n");
}

/** JSON with sorted keys and one trailing newline, so diffs stay small and stable. */
export function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  const sort = (item) =>
    Array.isArray(item)
      ? item.map(sort)
      : item && typeof item === "object"
        ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, sort(item[key])]))
        : item;
  writeFileSync(file, `${JSON.stringify(sort(value), null, 1)}\n`);
}

export function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  const relative = path.relative(process.cwd(), file) || file;
  let value;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${relative} is not valid JSON (${error.message}). Fix it or restore it from git.`);
  }
  // The file must hold the same kind of value as the fallback: a list or an object.
  if (fallback !== null && fallback !== undefined) {
    const expected = Array.isArray(fallback) ? "list" : "object";
    const actual = Array.isArray(value) ? "list" : value === null ? "null" : typeof value;
    if (expected !== actual) throw new Error(`${relative} should hold a JSON ${expected}, not ${actual}.`);
  }
  return value;
}
