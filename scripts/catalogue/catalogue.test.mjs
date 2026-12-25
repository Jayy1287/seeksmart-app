// Tests for the catalogue tooling: page reading, robots.txt, the careful fetcher, the
// recheck's judgements, the queue, proposals and the publish diff. No network access:
// every page comes from a fake fetch.
//
//   node scripts/catalogue/catalogue.test.mjs

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { toolChanges } from "./diff.mjs";
import { BOT_TOKEN, createFetcher, USER_AGENT } from "./fetcher.mjs";
import { propose } from "./propose.mjs";
import { buildQueue, freshness, inspectTool, openFindings, renderReport, runRecheck, selectTools } from "./recheck.mjs";
import { isAllowed, parseRobots, ruleMatches } from "./robots.mjs";
import {
  canonicalAmount,
  extractAmounts,
  htmlToText,
  looksBlocked,
  looksLikePricingUrl,
  pageTitle,
  registrableDomain,
  shutdownNotice,
  siteIdentity
} from "./web.mjs";

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

// --- Reading pages -----------------------------------------------------------------

await test("htmlToText keeps visible text only", () => {
  const html = `<html><head><title>X</title><style>.a{}</style><script>var price="$999"</script></head>
    <body><!-- $5 --><h1>Plans&nbsp;&amp; pricing</h1><p>From &#36;8 &euro;9</p><noscript>$7</noscript></body></html>`;
  assert.equal(htmlToText(html), "X Plans & pricing From $8 €9");
});

await test("canonicalAmount reads separators the same way everywhere", () => {
  assert.equal(canonicalAmount("1,299"), "1299");
  assert.equal(canonicalAmount("1.299"), "1299");
  assert.equal(canonicalAmount("1 299"), "1299");
  assert.equal(canonicalAmount("1.299,50"), "1299.5");
  assert.equal(canonicalAmount("8.00"), "8");
  assert.equal(canonicalAmount("2,99"), "2.99");
});

await test("extractAmounts finds currency amounts and skips bare numbers and zero", () => {
  const text = "Team $8 per user. Pro €1.299,00 a year. Rs. 999 monthly. USD 49 or 49 € or £12.50. 500 users. $0 free. 2026";
  assert.deepEqual(extractAmounts(text), ["8", "12.5", "49", "999", "1299"]);
  assert.deepEqual(extractAmounts("Quote needed; no prices are published. Checked 19 December 2026."), []);
  assert.deepEqual(extractAmounts("Free to try 30 days; 14 usd-style words"), [], "currency codes are capitals only");
  assert.deepEqual(extractAmounts("Starter $8K a year, Scale $1.5M, Team $8 monthly, Pro €25 Mo"), ["8", "25", "8000", "1500000"]);
});

await test("registrableDomain groups a company's hosts", () => {
  assert.equal(registrableDomain("www.app.acme.co.uk"), "acme.co.uk");
  assert.equal(registrableDomain("app.acme.io"), "acme.io");
  assert.equal(registrableDomain("acme.com"), "acme.com");
  assert.equal(registrableDomain("shop.acme.com.au"), "acme.com.au");
});

await test("looksLikePricingUrl spots price pages in several languages", () => {
  assert.ok(looksLikePricingUrl("https://acme.com/pricing"));
  assert.ok(looksLikePricingUrl("https://acme.de/preise"));
  assert.ok(looksLikePricingUrl("https://acme.fr/tarifs"));
  assert.ok(!looksLikePricingUrl("https://acme.com/"));
  assert.ok(!looksLikePricingUrl("https://acme.com/blog/how-we-work"));
});

await test("looksBlocked recognises refusals but not normal pages", () => {
  const none = new Headers();
  assert.ok(looksBlocked(403, none, ""));
  assert.ok(looksBlocked(429, none, ""));
  assert.ok(looksBlocked(503, none, "<title>Just a moment...</title>"));
  assert.ok(looksBlocked(200, new Headers({ "cf-mitigated": "challenge" }), ""));
  assert.ok(!looksBlocked(200, none, "<h1>Pricing</h1>"));
  assert.ok(!looksBlocked(404, none, "not found"));
});

await test("shutdownNotice needs strong wording", () => {
  assert.match(shutdownNotice("Update: Acme is shutting down on 1 March. Export your data.") ?? "", /shutting down/);
  assert.match(shutdownNotice("This product has been discontinued.") ?? "", /discontinued/);
  assert.equal(shutdownNotice("Compassionate end of life care, planned with families."), null);
  assert.equal(shutdownNotice("Sold out: this size is no longer available."), null);
});

// --- robots.txt ----------------------------------------------------------------------

await test("robots: our own group wins over *", () => {
  const groups = parseRobots("User-agent: *\nDisallow: /\n\nUser-agent: SeekSmartCatalogueCheck\nAllow: /\n");
  assert.ok(isAllowed(groups, "SeekSmartCatalogueCheck", "/pricing"));
  assert.ok(!isAllowed(groups, "SomeOtherBot", "/pricing"));
});

await test("robots: longest rule wins, Allow wins ties, wildcards and $ work", () => {
  const groups = parseRobots(
    "User-agent: *\nDisallow: /app\nAllow: /app/pricing\nDisallow: /*.pdf$\nDisallow: /tie\nAllow: /tie\nDisallow:\n# comment\n"
  );
  assert.ok(!isAllowed(groups, "SeekSmartCatalogueCheck", "/app/settings"));
  assert.ok(isAllowed(groups, "SeekSmartCatalogueCheck", "/app/pricing"));
  assert.ok(!isAllowed(groups, "SeekSmartCatalogueCheck", "/files/a.pdf"));
  assert.ok(isAllowed(groups, "SeekSmartCatalogueCheck", "/files/a.pdf?x=1"));
  assert.ok(isAllowed(groups, "SeekSmartCatalogueCheck", "/tie"));
  assert.ok(isAllowed(groups, "SeekSmartCatalogueCheck", "/"));
});

await test("robots: several agents share one group", () => {
  const groups = parseRobots("User-agent: a\nUser-agent: seeksmartcataloguecheck\nDisallow: /private\n");
  assert.ok(!isAllowed(groups, "SeekSmartCatalogueCheck", "/private/x"));
});

// --- The fetcher -------------------------------------------------------------------

function fakeFetch(pages) {
  const calls = [];
  const inFlight = new Map();
  let maxPerHost = 0;
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const host = new URL(url).host;
    inFlight.set(host, (inFlight.get(host) ?? 0) + 1);
    maxPerHost = Math.max(maxPerHost, inFlight.get(host));
    await new Promise((resolve) => setTimeout(resolve, 2));
    inFlight.set(host, inFlight.get(host) - 1);
    const page = pages[url];
    if (page instanceof Error) throw page;
    if (!page) return response(url, 404, "missing");
    return response(page.finalUrl ?? url, page.status ?? 200, page.body ?? "", page.headers);
  };
  return { fetch, calls, maxPerHost: () => maxPerHost };
}
function response(url, status, body, headers = { "content-type": "text/html" }) {
  return { url, status, headers: new Headers(headers), body: null, text: async () => body };
}
const networkError = (code) => Object.assign(new TypeError("fetch failed"), { cause: { code } });
const instant = { hostDelayMs: 0, sleep: async () => undefined };

await test("fetcher classifies pages and names itself", async () => {
  const fake = fakeFetch({
    "https://a.com/robots.txt": { body: "User-agent: *\nDisallow: /secret\n", headers: { "content-type": "text/plain" } },
    "https://a.com/": { body: "<h1>Hello</h1>" },
    "https://a.com/pricing": { status: 403, body: "no" },
    "https://b.com/robots.txt": { status: 500 },
    "https://c.com/robots.txt": networkError("ENOTFOUND"),
    "https://c.com/": networkError("ENOTFOUND")
  });
  const fetcher = createFetcher({ fetch: fake.fetch, ...instant });
  const [ok, blocked, missing, secret, serverRobots, gone] = await Promise.all([
    fetcher.get("https://a.com/"),
    fetcher.get("https://a.com/pricing"),
    fetcher.get("https://a.com/old"),
    fetcher.get("https://a.com/secret/x"),
    fetcher.get("https://b.com/"),
    fetcher.get("https://c.com/")
  ]);
  assert.equal(ok.outcome, "ok");
  assert.equal(blocked.outcome, "blocked");
  assert.equal(missing.outcome, "dead");
  assert.equal(secret.outcome, "robots");
  assert.equal(serverRobots.outcome, "robots", "robots.txt server error means stay out (RFC 9309)");
  assert.equal(gone.outcome, "dead");
  assert.equal(fake.calls.filter(({ url }) => url === "https://a.com/robots.txt").length, 1, "robots.txt read once per site");
  assert.ok(fake.calls.every(({ init }) => init.headers["user-agent"] === USER_AGENT));
  assert.equal(fake.maxPerHost(), 1, "one request at a time per site");
});

await test("the methodology page explains the bot its user agent links to", () => {
  const page = readFileSync("src/app/methodology/page.tsx", "utf8");
  assert.match(USER_AGENT, /\/methodology#rechecks\)$/);
  assert.match(page, /id="rechecks"/);
  assert.match(page, new RegExp(`const RECHECK_BOT = "${BOT_TOKEN}"`));
});

await test("fetcher retries a timeout once but never a refusal", async () => {
  let attempts = 0;
  const fetch = async (url) => {
    if (url.endsWith("robots.txt")) return response(url, 404, "");
    attempts += 1;
    if (attempts === 1) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    return response(url, 429, "slow down");
  };
  const result = await createFetcher({ fetch, ...instant }).get("https://d.com/");
  assert.equal(result.outcome, "blocked");
  assert.equal(attempts, 2);
});

// --- Judging a tool ----------------------------------------------------------------

const baseTool = {
  slug: "acme-scan",
  name: "Acme Scan",
  websiteUrl: "https://acme.com",
  sources: ["https://acme.com/pricing", "https://review.example/acme"],
  pricingNote: "Team plan is $8 per user a month. Checked 19 December 2026.",
  checkedAt: "2026-12-19",
  slice: "manufacturing"
};
const ok = (url, body, extra = {}) => [url, { url, outcome: "ok", status: 200, text: body, contentType: "text/html", finalUrl: url, ...extra }];
const results = (...entries) => new Map(entries);

await test("a matching price raises nothing and sets a baseline", () => {
  const { entry, findings } = inspectTool(
    baseTool,
    results(ok("https://acme.com", "<p>Acme</p>"), ok("https://acme.com/pricing", "<p>Team $8</p><p>Pro $20</p>"), ok("https://review.example/acme", "review")),
    {},
    { today: "2026-12-24" }
  );
  assert.deepEqual(findings, []);
  assert.deepEqual(entry.urls["https://acme.com/pricing"].baseline, { prices: ["8", "20"], since: "2026-12-24" });
});

await test("price-not-found when the price page shows other prices", () => {
  const { findings } = inspectTool(
    baseTool,
    results(ok("https://acme.com", "x"), ok("https://acme.com/pricing", "<p>Team $12</p>"), ok("https://review.example/acme", "x")),
    {},
    { today: "2026-12-24" }
  );
  assert.deepEqual(findings.map(({ key }) => key), ["price-not-found"]);
  assert.match(findings[0].message, /note mentions 8; the page shows 12/);
});

await test("no price judgement when the page draws prices with JavaScript", () => {
  const { findings } = inspectTool(
    baseTool,
    results(ok("https://acme.com", "x"), ok("https://acme.com/pricing", "<div id=root></div>"), ok("https://review.example/acme", "x")),
    {},
    { today: "2026-12-24" }
  );
  assert.deepEqual(findings, []);
});

await test("price-changed persists until the tool is verified again", () => {
  const previous = { urls: { "https://acme.com/pricing": { baseline: { prices: ["8", "20"], since: "2026-12-20" } } } };
  const page = results(ok("https://acme.com", "x"), ok("https://acme.com/pricing", "<p>Team $8</p><p>Pro $25</p>"), ok("https://review.example/acme", "x"));
  const first = inspectTool(baseTool, page, previous, { today: "2027-01-05" });
  assert.deepEqual(first.findings.map(({ key }) => key), ["price-changed"]);
  assert.match(first.findings[0].message, /now also shows 25; no longer shows 20/);
  // A week later, still unverified: the old baseline is kept, so the flag stays.
  const second = inspectTool(baseTool, page, first.entry, { today: "2027-01-12" });
  assert.deepEqual(second.findings.map(({ key }) => key), ["price-changed"]);
  // Someone verifies and moves checkedAt: the baseline starts again from today's page.
  const verified = inspectTool({ ...baseTool, checkedAt: "2027-01-13" }, page, second.entry, { today: "2027-01-19" });
  assert.deepEqual(verified.findings, []);
  assert.equal(verified.entry.urls["https://acme.com/pricing"].baseline.since, "2027-01-19");
});

await test("an unreadable price page keeps its baseline", () => {
  const previous = { urls: { "https://acme.com/pricing": { baseline: { prices: ["8"], since: "2026-12-20" } } } };
  const { entry } = inspectTool(
    baseTool,
    results(ok("https://acme.com", "x"), ["https://acme.com/pricing", { url: "https://acme.com/pricing", outcome: "blocked", status: 403 }]),
    previous,
    { today: "2027-01-05" }
  );
  assert.deepEqual(entry.urls["https://acme.com/pricing"].baseline, previous.urls["https://acme.com/pricing"].baseline);
});

await test("a dead website is a warning first and an error when it stays dead", () => {
  const dead = results(["https://acme.com", { url: "https://acme.com", outcome: "dead", detail: "the domain no longer resolves" }]);
  const first = inspectTool(baseTool, dead, {}, { today: "2027-01-05" });
  assert.equal(first.findings[0].key, "website-unreachable");
  assert.equal(first.findings[0].severity, "warning");
  const second = inspectTool(baseTool, dead, first.entry, { today: "2027-01-12" });
  assert.equal(second.findings[0].severity, "error");
  assert.equal(second.entry.deadStreak, 2);
});

await test("moves to another company domain, shutdown notices and dead sources are flagged", () => {
  const { findings } = inspectTool(
    baseTool,
    results(
      ok("https://acme.com", "<title>Bigco Platform</title><p>Acme is shutting down. Join Bigco.</p>", { finalUrl: "https://bigco.com/acme" }),
      ["https://acme.com/pricing", { url: "https://acme.com/pricing", outcome: "dead", status: 404, detail: "page not found (404)" }],
      ok("https://review.example/acme", "x")
    ),
    {},
    { today: "2027-01-05" }
  );
  assert.deepEqual(findings.map(({ key }) => key).sort(), ["shutdown-notice", "source-unreachable", "website-moved"]);
  assert.match(findings.find(({ key }) => key === "website-moved").message, /bigco\.com.*Bigco Platform/);
});

await test("a redirect within the same company is not a move", () => {
  const { findings } = inspectTool(
    baseTool,
    results(ok("https://acme.com", "x", { finalUrl: "https://www.acme.com/en/" }), ok("https://acme.com/pricing", "$8"), ok("https://review.example/acme", "x")),
    {},
    { today: "2027-01-05" }
  );
  assert.deepEqual(findings, []);
});

await test("a site that refuses readers is noted, not flagged", () => {
  const { findings } = inspectTool(
    baseTool,
    results(["https://acme.com", { url: "https://acme.com", outcome: "blocked", status: 403, detail: "refused automated readers (403)" }]),
    {},
    { today: "2027-01-05" }
  );
  assert.deepEqual(findings.map(({ key, severity }) => `${key}:${severity}`), ["unreadable:info"]);
});

// --- Choosing, queueing, reporting ------------------------------------------------

const tools = [
  { ...baseTool, slug: "a", name: "A", checkedAt: "2026-12-19" },
  { ...baseTool, slug: "b", name: "B | Pipes", checkedAt: "2026-06-01" },
  { ...baseTool, slug: "c", name: "C", checkedAt: "2026-12-20" },
  { ...baseTool, slug: "d", name: "D", checkedAt: "2026-12-18" }
];
const state = {
  tools: {
    a: { lastRun: "2027-01-01", findings: [] },
    b: { lastRun: "2027-01-01", findings: [{ key: "price-not-found", severity: "warning", url: "https://acme.com/pricing", message: "x | y" }] },
    c: { lastRun: "2027-01-01", findings: [{ key: "website-unreachable", severity: "error", url: "https://acme.com", message: "gone" }] }
  }
};

await test("selectTools puts flagged tools first, then those never or least recently read", () => {
  assert.deepEqual(selectTools(tools, state, { limit: 3 }).map(({ slug }) => slug), ["b", "d", "a"]);
  assert.deepEqual(selectTools(tools, state, { limit: 10 }).map(({ slug }) => slug), ["b", "c", "d", "a"]);
  assert.deepEqual(selectTools(tools, state, { slugs: ["c"] }).map(({ slug }) => slug), ["c"]);
  assert.throws(() => selectTools(tools, state, { slugs: ["zzz"] }), /Unknown tool/);
});

await test("buildQueue orders errors, warnings, then overdue, and honours ignores", () => {
  const queue = buildQueue(tools, state, [], "2027-01-05", { overdueDays: 180 });
  assert.deepEqual(queue.items.map(({ slug, reason }) => `${slug}:${reason}`), ["c:flagged", "b:flagged"]);
  const later = buildQueue(tools, state, [], "2027-07-01", { overdueDays: 180 });
  assert.deepEqual(later.items.map(({ slug, reason }) => `${slug}:${reason}`), ["c:flagged", "b:flagged", "d:overdue", "a:overdue"]);
  const ignores = [{ slug: "b", finding: "price-not-found", reason: "Prices shown in euros only", until: "2027-03-01" }];
  const reasons = (date) => buildQueue(tools, state, ignores, date).items.map(({ slug, reason }) => `${slug}:${reason}`);
  // Ignored, b is no longer flagged, but its verification is still overdue.
  assert.deepEqual(reasons("2027-01-05"), ["c:flagged", "b:overdue"]);
  assert.deepEqual(reasons("2027-03-02"), ["c:flagged", "b:flagged"], "ignores expire");
});

await test("openFindings and the report escape table cells and link each tool", () => {
  assert.equal(openFindings(state, [], "2027-01-05").length, 2);
  const report = renderReport({ tools, state, ignores: [], today: "2027-01-05", stats: { tools: 2, pages: 5, outcomes: { ok: 5 } } });
  assert.match(report, /^# Catalogue recheck, 2027-01-05/);
  assert.match(report, /\| \[B \\\| Pipes\]\(\.\.\/tools\/b\.json\) \| warning \| price-not-found \| x \\\| y \[page\]/);
  assert.ok(report.indexOf("website-unreachable") < report.indexOf("price-not-found"), "errors first");
});

await test("a verification on or after the read closes its findings; removed tools drop out", () => {
  assert.equal(openFindings(state, [], "2027-01-05", tools).length, 2);
  const verified = tools.map((tool) => (tool.slug === "c" ? { ...tool, checkedAt: "2027-01-01" } : tool));
  assert.deepEqual(openFindings(state, [], "2027-01-05", verified).map(({ slug }) => slug), ["b"]);
  const removed = tools.filter((tool) => tool.slug !== "b");
  assert.deepEqual(openFindings(state, [], "2027-01-05", removed).map(({ slug }) => slug), ["c"]);
  assert.deepEqual(buildQueue(verified, state, [], "2027-01-05").items.map(({ slug }) => slug), ["b"]);
});

await test("freshness counts overdue verifications", () => {
  assert.deepEqual(freshness(tools, "2027-01-05", 180), { medianDays: 18, oldestDays: 218, overdue: 1, overdueDays: 180 });
});

await test("runRecheck reads every page once, records outcomes and forgets removed tools", async () => {
  const fake = fakeFetch({
    "https://acme.com/robots.txt": { status: 404 },
    "https://review.example/robots.txt": { status: 404 },
    "https://acme.com": { body: "x" },
    "https://acme.com/pricing": { body: "<p>$8</p>" },
    "https://review.example/acme": { body: "x" }
  });
  const previous = { tools: { gone: { lastRun: "2026-12-01", findings: [] } } };
  const { state: next, stats } = await runRecheck({
    tools: [baseTool],
    state: previous,
    fetcher: createFetcher({ fetch: fake.fetch, ...instant }),
    today: "2027-01-05",
    limit: 10
  });
  assert.deepEqual(Object.keys(next.tools), ["acme-scan"]);
  assert.equal(stats.pages, 3);
  assert.deepEqual(stats.outcomes, { ok: 3 });
  assert.equal(next.lastRun, "2027-01-05");
});

// --- Proposals and the publish diff -------------------------------------------------

await test("propose finds listed and rejected duplicates", () => {
  const listed = [{ ...baseTool, alternatives: ["New Thing"] }];
  const rejected = [{ slug: "old-scan", name: "Old Scan", websiteUrl: "https://oldscan.io", reason: "Waitlist only, no way to buy it." }];
  const same = propose({ url: "https://www.acme.com/product", tools: listed, rejected, today: "2027-01-05" });
  assert.equal(same.blocking, true);
  assert.equal(same.matches[0].why, "same website");
  const before = propose({ url: "https://app.oldscan.io", name: "Old Scan", tools: listed, rejected, today: "2027-01-05" });
  assert.equal(before.blocking, false);
  assert.equal(before.matches[0].kind, "rejected");
  assert.match(before.verdict, /Turned down before/);
  const fresh = propose({ url: "https://newthing.ai", name: "New Thing", tools: listed, rejected, today: "2027-01-05" });
  assert.deepEqual(fresh.matches, []);
  assert.deepEqual(fresh.namedAsAlternativeBy, ["acme-scan"]);
  assert.equal(fresh.record.checkedAt, "2027-01-05");
  assert.throws(() => propose({ url: "http://insecure.com", tools: listed, rejected, today: "2027-01-05" }), /https/);
});

await test("propose does not treat shared platforms as one company", () => {
  const listed = [{ ...baseTool, slug: "gemini-thing", name: "Gemini Thing", websiteUrl: "https://cloud.google.com/thing" }];
  const result = propose({ url: "https://workspace.google.com/other", name: "Other", tools: listed, rejected: [], today: "2027-01-05" });
  assert.deepEqual(result.matches, []);
});

await test("toolChanges names changed fields and fit scores", () => {
  const before = { ...baseTool, useCases: [{ slug: "u1", fitScore: 80, bestFor: "a" }, { slug: "u2", fitScore: 70, bestFor: "b" }] };
  const after = {
    ...baseTool,
    pricingNote: "Team plan is $9.",
    checkedAt: "2027-01-05",
    useCases: [{ slug: "u1", fitScore: 84, bestFor: "a" }, { slug: "u3", fitScore: 75, bestFor: "c" }]
  };
  assert.deepEqual(toolChanges(before, after), { fields: ["checkedAt", "pricingNote"], fits: ["u1 80 -> 84", "u3 added (75)", "u2 removed"] });
});

// --- The command line, end to end on the real catalogue (offline commands only) ----

const cli = (...args) => spawnSync(process.execPath, ["scripts/catalogue.mjs", ...args], { encoding: "utf8", env: { ...process.env, CATALOGUE_TODAY: "2027-01-05" } });

await test("cli: check, help and unknown commands", () => {
  assert.equal(cli("check").status, 0);
  assert.match(cli("help").stdout, /recheck/);
  assert.equal(cli("nonsense").status, 2);
});

await test("cli: stale lists every tool by age", () => {
  const rows = JSON.parse(cli("stale", "--json").stdout);
  assert.ok(rows.length > 0);
  assert.ok(rows.every((row, index) => index === 0 || rows[index - 1].ageDays >= row.ageDays));
});

await test("cli: propose exits 1 for a listed tool", () => {
  const [first] = JSON.parse(cli("stale", "--json").stdout);
  const tool = JSON.parse(execFileSync("cat", [`catalogue/tools/${first.slug}.json`], { encoding: "utf8" }));
  const result = cli("propose", tool.websiteUrl);
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).blocking, true);
});

await test("cli: diff gives valid JSON against the published commit", () => {
  const result = cli("diff", "--json");
  assert.equal(result.status, 0, result.stderr);
  const diff = JSON.parse(result.stdout);
  assert.match(diff.from.commit, /^[0-9a-f]{40}$/);
  assert.equal(typeof diff.empty, "boolean");
});

await test("cli: ignore refuses unknown findings and short reasons", () => {
  assert.notEqual(cli("ignore", "zzz-not-a-tool", "price-changed", "a long enough reason here").status, 0);
  const [first] = JSON.parse(cli("stale", "--json").stdout);
  assert.notEqual(cli("ignore", first.slug, "made-up", "a long enough reason here").status, 0);
  assert.notEqual(cli("ignore", first.slug, "price-changed", "short").status, 0);
});

// --- Hardening found by adversarial testing ----------------------------------------

await test("robots wildcards match in linear time and as RFC 9309 says", () => {
  const started = Date.now();
  const groups = parseRobots("User-agent: *\nDisallow: /*a*a*a*a*a*a*a*a*a*a*a*a*b");
  assert.equal(isAllowed(groups, BOT_TOKEN, `/${"a".repeat(5000)}`), true);
  assert.ok(Date.now() - started < 200, "a hostile rule must not stall the run");
  assert.equal(ruleMatches("/*.pdf$", "/a/b.pdf"), true);
  assert.equal(ruleMatches("/*.pdf$", "/a/b.pdf?x"), false);
  assert.equal(ruleMatches("/a*b*c", "/aXbYc/z"), true);
  assert.equal(ruleMatches("/a*b*c", "/aXcYb"), false);
  // Our token, case and version aside; not any group whose name is part of it.
  assert.equal(isAllowed(parseRobots("User-agent: S\nDisallow: /\nUser-agent: *\nDisallow: /x"), BOT_TOKEN, "/y"), true);
  assert.equal(isAllowed(parseRobots("\uFEFFUser-agent: seeksmartcataloguecheck/1.0\r\nDisallow: /"), BOT_TOKEN, "/y"), false);
  // Percent-encoding is compared decoded.
  assert.equal(isAllowed(parseRobots("User-agent: *\nDisallow: /preços"), BOT_TOKEN, "/pre%C3%A7os"), false);
});

await test("page reading stays fast and careful on malformed HTML", () => {
  const started = Date.now();
  htmlToText("<!--".repeat(50000));
  htmlToText("<script>".repeat(50000));
  assert.ok(Date.now() - started < 500, "unclosed openers must not rescan the page");
  assert.equal(htmlToText("1 < 2 and 3 > 2 <b>yes</b>"), "1 < 2 and 3 > 2 yes");
  assert.equal(htmlToText("a <!-- open forever $5"), "a");
  assert.equal(pageTitle('<svg><title>icon</title></svg><title>Real</title>'), "Real");
});

await test("price pages are whole words in short path segments", () => {
  for (const path of ["/pricing", "/canva-pricing/", "/pricing.md", "/compare-plans/", "/fr/tarifs", "/en-gb/buy"]) {
    assert.equal(looksLikePricingUrl(`https://x.com${path}`), true, path);
  }
  for (const path of ["/blog/planning-tips", "/coffee", "/feedback", "/airplane", "/?utm_campaign=plan", "/2025/08/autodesk-cuts-prices-of-flow-studio-subscriptions/"]) {
    assert.equal(looksLikePricingUrl(`https://x.com${path}`), false, path);
  }
  assert.deepEqual(extractAmounts("$19 M users, from $8K, 100 kr"), ["19", "100", "8000"]);
});

await test("shutdown notices are about the product, not a part of it", () => {
  assert.equal(shutdownNotice("We are shutting down our legacy API in June."), null);
  assert.equal(shutdownNotice("Feature X has been discontinued."), null);
  assert.equal(shutdownNotice("Our clinic is no longer accepting new customers.", "Acme Scan"), null);
  assert.match(shutdownNotice("We're shutting down Acme on 1 June.", "Acme Scan") ?? "", /shutting down/);
});

await test("site identity ignores ports and keeps shared platforms apart", () => {
  assert.equal(registrableDomain("acme.co.uk:8443"), "acme.co.uk");
  assert.equal(registrableDomain("192.168.0.1"), "192.168.0.1");
  assert.equal(siteIdentity("www.app.acme.com"), "acme.com");
  assert.notEqual(siteIdentity("foo.vercel.app"), siteIdentity("parked.vercel.app"));
});

await test("a real timeout (DOMException code 20) is retried and named", async () => {
  let attempts = 0;
  const fetch = async (url) => {
    if (url.endsWith("robots.txt")) return response(url, 404, "");
    attempts += 1;
    throw new DOMException("This operation was aborted", "AbortError");
  };
  const result = await createFetcher({ fetch, ...instant }).get("https://t.com/");
  assert.equal(attempts, 2);
  assert.equal(result.detail, "timed out");
});

await test("robots.txt on a dead domain means dead; unreachable means hands off", async () => {
  const dns = Object.assign(new Error("fetch failed"), { cause: { code: "ENOTFOUND" } });
  const refused = Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } });
  const dead = await createFetcher({ fetch: async () => { throw dns; }, ...instant }).get("https://gone.example/");
  assert.equal(dead.outcome, "dead");
  let pageRequests = 0;
  const shy = await createFetcher({
    fetch: async (url) => {
      if (url.endsWith("robots.txt")) throw refused;
      pageRequests += 1;
      return response(url, 200, "x");
    },
    ...instant
  }).get("https://down.example/");
  assert.equal(shy.outcome, "error");
  assert.equal(pageRequests, 0, "RFC 9309: an unreachable robots.txt means do not crawl");
});

await test("a website that keeps failing is flagged; an error does not reset a dead streak", () => {
  const failing = results(["https://acme.com", { outcome: "error", detail: "server answered 502" }]);
  let previous = {};
  for (let run = 1; run <= 3; run += 1) previous = inspectTool(baseTool, failing, previous, { today: "2026-12-24" }).entry;
  assert.equal(previous.errorStreak, 3);
  assert.ok(previous.findings.some(({ key }) => key === "website-error"));
  const dead = results(["https://acme.com", { outcome: "dead", detail: "page not found (404)" }]);
  let entry = inspectTool(baseTool, dead, {}, { today: "2026-12-24" }).entry;
  entry = inspectTool(baseTool, failing, entry, { today: "2026-12-31" }).entry;
  entry = inspectTool(baseTool, dead, entry, { today: "2027-01-07" }).entry;
  assert.equal(entry.deadStreak, 2);
});

await test("diff ignores key order inside nested objects", () => {
  const before = { slug: "a", edge: { x: 1, y: 2 }, useCases: [] };
  const after = { slug: "a", edge: { y: 2, x: 1 }, useCases: [] };
  assert.deepEqual(toolChanges(before, after).fields, []);
});

await test("propose names products on shared platforms and refuses an empty slug", () => {
  const github = propose({ url: "https://acme-tools.github.io/", tools: [], rejected: [], today: "2027-01-05" });
  assert.equal(github.suggestedSlug, "acme-tools");
  assert.throws(() => propose({ url: "https://x.ai", name: "!!!", tools: [], rejected: [], today: "2027-01-05" }), /no slug/);
});

await test("cli: mistakes are refused clearly, with no stack trace and no full crawl", () => {
  for (const args of [["recheck", "--dry-run", "--tools", ","], ["stale", "--days", "abc"], ["stale", "--bogus"], ["check", "no-such-slice"], ["next", "abc"]]) {
    const result = cli(...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.doesNotMatch(result.stderr, /\n\s+at /, `${args.join(" ")} printed a stack trace`);
  }
  const [first] = JSON.parse(cli("stale", "--json").stdout);
  assert.equal(cli("ignore", first.slug, "toString", "a long enough reason here").status, 2);
  const badDate = spawnSync(process.execPath, ["scripts/catalogue.mjs", "stale"], {
    encoding: "utf8",
    env: { ...process.env, CATALOGUE_TODAY: "2026-02-30" }
  });
  assert.equal(badDate.status, 2);
  assert.match(badDate.stderr, /CATALOGUE_TODAY/);
});

console.log(`Catalogue tooling tests passed (${passed}).`);
