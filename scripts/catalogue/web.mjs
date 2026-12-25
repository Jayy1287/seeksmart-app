// Reading vendor pages without a browser: turn HTML into text, pull out the prices on it,
// and recognise pages that block automated readers. No network access happens here, so
// everything in this file is covered by plain unit tests.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", euro: "€", pound: "£", yen: "¥" };

const RAW_TEXT = /<(!--|script\b|style\b|noscript\b|svg\b|template\b)/gi;

/**
 * Drops comments and elements whose content is not visible text. Scans forward with
 * indexOf, so it stays linear: an unclosed "<!--" or "<script" drops the rest of the
 * page instead of making a regular expression rescan it once per opener.
 */
function stripRawText(html) {
  const lower = html.toLowerCase();
  let out = "";
  let position = 0;
  RAW_TEXT.lastIndex = 0;
  for (let match = RAW_TEXT.exec(html); match; match = RAW_TEXT.exec(html)) {
    out += `${html.slice(position, match.index)} `;
    const opener = match[1].toLowerCase();
    const closer = opener === "!--" ? "-->" : `</${opener}`;
    const end = lower.indexOf(closer, match.index + match[0].length);
    if (end === -1) return out;
    const close = closer === "-->" ? end + 3 : lower.indexOf(">", end);
    if (close === -1) return out;
    position = closer === "-->" ? close : close + 1;
    RAW_TEXT.lastIndex = position;
  }
  return out + html.slice(position);
}

/** Visible text of an HTML page, with scripts, styles and markup removed. */
export function htmlToText(html) {
  return stripRawText(String(html))
    // A tag starts with a letter, "/" or "!": a bare "1 < 2" is text.
    .replace(/<[a-z/!][^>]*>/gi, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code) => {
      if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? match;
      const value = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      const surrogate = value >= 0xd800 && value <= 0xdfff;
      return Number.isFinite(value) && value > 0 && value < 0x110000 && !surrogate ? String.fromCodePoint(value) : match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** The page title, used in reports to show what a moved address now leads to. */
export function pageTitle(html) {
  // The document's own title, not one inside an inline <svg>.
  const head = String(html).replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, " ");
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
  return match ? htmlToText(match[1]).slice(0, 120) : null;
}

const SYMBOL = String.raw`(?:US\$|A\$|C\$|NZ\$|S\$|HK\$|R\$|Rs\.?|kr\b|zł|[$€£¥₹₩₽₺₪฿₫])`;
const CODE = String.raw`(?:USD|EUR|GBP|INR|JPY|AUD|CAD|CHF|SGD|NZD|HKD|SEK|NOK|DKK|PLN|BRL|MXN|ZAR|AED|KRW|CNY|IDR|MYR|PHP|THB|VND|TRY|ILS)`;
const NUMBER = String.raw`\d{1,3}(?:[,.\u00a0\u202f ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
// "$8K" and "$1.5M" are common on price pages for larger plans. The suffix touches the
// number and ends the word, so "$8 monthly" and "$19 M users" are not read as millions.
const SUFFIX = String.raw`(?:([kKmM])(?![A-Za-z]))?`;
const PRICE = new RegExp(
  String.raw`(?:${SYMBOL}|\b${CODE})\s?(${NUMBER})${SUFFIX}|(${NUMBER})\s?(?:${SYMBOL}|${CODE}\b)`,
  "g"
);
const MULTIPLIER = { k: 1_000, m: 1_000_000 };

/**
 * Turns a written amount into one canonical form, so "1,299", "1.299" and "1 299" all
 * read as 1299 and "8.00" reads as 8. Applied to both sides of every comparison, so an
 * ambiguous separator is at least read the same way on the page and in the record.
 */
export function canonicalAmount(raw, suffix) {
  let value = String(raw).replace(/[\u00a0\u202f ]/g, " ").trim();
  if (/^\d{1,3}([,. ]\d{3})+([.,]\d{1,2})?$/.test(value)) {
    const decimal = /[.,](\d{1,2})$/.exec(value);
    const whole = (decimal ? value.slice(0, -decimal[0].length) : value).replace(/[,. ]/g, "");
    value = decimal ? `${whole}.${decimal[1]}` : whole;
  } else {
    value = value.replace(",", ".");
  }
  const number = Number(value) * (suffix ? MULTIPLIER[suffix.toLowerCase()] : 1);
  if (!Number.isFinite(number)) return null;
  return String(Math.round(number * 100) / 100);
}

/** Every amount written with a currency on the page, canonical and sorted. */
export function extractAmounts(text, limit = 60) {
  const found = new Set();
  for (const match of String(text).matchAll(PRICE)) {
    const amount = match[1] !== undefined ? canonicalAmount(match[1], match[2]) : canonicalAmount(match[3]);
    // Zero is "free", which says nothing about whether the price changed.
    if (amount !== null && amount !== "0") found.add(amount);
    if (found.size >= limit) break;
  }
  return [...found].sort((a, b) => Number(a) - Number(b));
}

// Country-code second levels under which a company registers its name, so that
// acme.co.uk and shop.acme.co.uk count as one site. Covers the regions in the catalogue;
// anything else falls back to the last two labels, which is right for most domains.
const SECOND_LEVELS = new Set([
  "co.uk", "org.uk", "ac.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp", "ne.jp", "or.jp",
  "co.in", "net.in", "org.in", "co.kr", "or.kr", "com.br", "com.mx", "com.ar", "com.co", "com.pe",
  "co.za", "com.ng", "co.ke", "com.eg", "com.cn", "com.hk", "com.tw", "com.sg", "com.my", "co.id",
  "com.ph", "co.th", "com.vn", "com.tr", "co.il", "com.sa", "com.pk", "com.bd", "co.ug", "co.tz"
]);

/** The part of a host name a company registers: www.app.acme.co.uk -> acme.co.uk. */
export function registrableDomain(host) {
  const name = String(host).toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  // An IP address has no registrable part.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(name) || name.includes(":") || name.startsWith("[")) return name;
  const labels = name.split(".");
  if (labels.length <= 2) return labels.join(".");
  const lastTwo = labels.slice(-2).join(".");
  return SECOND_LEVELS.has(lastTwo) ? labels.slice(-3).join(".") : lastTwo;
}

// Platforms that host many unrelated products, where sharing a domain proves nothing:
// for these the whole host name identifies the product.
export const SHARED_PLATFORMS = new Set([
  "google.com", "microsoft.com", "apple.com", "amazon.com", "github.com", "github.io", "notion.site",
  "vercel.app", "netlify.app", "webflow.io", "framer.website", "framer.ai", "wixsite.com", "carrd.co",
  "adobe.com", "autodesk.com", "salesforce.com", "ibm.com", "oracle.com", "sap.com"
]);

/** What identifies a site: its registrable domain, or the full host on a shared platform. */
export function siteIdentity(host) {
  const name = String(host).toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
  const domain = registrableDomain(name);
  return SHARED_PLATFORMS.has(domain) ? name : domain;
}

// Words that name a price page, in the languages of the catalogue. They are matched as
// whole words inside a path segment ("canva-pricing", "compare-plans", "pricing.md"), so
// "/blog/planning-tips", "/coffee" or "/feedback" no longer count.
const PRICE_WORDS = new Set([
  "pricing", "price", "prices", "plan", "plans", "packages", "buy", "billing", "subscription", "subscriptions",
  "tarif", "tarifs", "tariffs", "tarife", "tarifa", "tarifas", "preis", "preise", "prijzen", "prezzi",
  "precio", "precios", "precos", "preços", "planos", "planes", "abonnement", "abonnements", "kakaku", "ryokin"
]);
// A segment of many words is an article slug ("autodesk-cuts-prices-of-flow-studio"). News
// stories keep changing the numbers around them, which raised false price alarms.
const MAX_SEGMENT_WORDS = 6;

/** Whether an address is probably the vendor's price page. */
export function looksLikePricingUrl(url) {
  try {
    const { pathname } = new URL(url);
    return safeDecode(pathname)
      .toLowerCase()
      .split("/")
      .some((segment) => {
        const words = segment.replace(/\.(?:html?|php|aspx?|md|pdf)$/, "").split(/[-_.+]+/).filter(Boolean);
        return words.length <= MAX_SEGMENT_WORDS && words.some((word) => PRICE_WORDS.has(word));
      });
  } catch {
    return false;
  }
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** A refusal page from a bot shield, as opposed to the product's own page. */
export function looksBlocked(status, headers, text) {
  if (status === 401 || status === 403 || status === 429) return true;
  const mitigated = typeof headers?.get === "function" && headers.get("cf-mitigated");
  if (mitigated) return true;
  if (status === 503 || status === 202 || status === 200) {
    const start = String(text).slice(0, 3000).toLowerCase();
    return /just a moment\.\.\.|attention required! \| cloudflare|verify you are human|are you a robot|enable javascript and cookies to continue|access denied \| /.test(start);
  }
  return false;
}

// Strong wording only: a sentence a vendor would put up when the product is going away.
const SHUTDOWN = /\b(?:we are|we're|is|are) (?:shutting down|winding down|sunsetting)\b|\bhas (?:shut down|been discontinued|been sunset)\b|\bwill be (?:discontinued|shut down|sunset)\b|\bis no longer accepting new (?:customers|sign-?ups)\b/i;
// "End of life" and "no longer available" are left out: care homes, hospices and stock
// pages use them every day.

// What is closing must be the product, not one part of it: "we are shutting down our
// legacy API" or "feature X has been discontinued" is normal product news.
const PART = /^\s*(?:our |the |its |this )?(?:legacy|old|older|classic|previous|deprecated|beta|v\d|version \d)\b|^\s*(?:our |the |its )?(?:\w+ ){0,2}(?:api|feature|integration|plugin|extension|app for|dashboard|endpoint|plan|tier|office|location)s?\b/i;

/** The sentence announcing a shutdown, if the page has one. */
export function shutdownNotice(text, name) {
  const page = String(text);
  for (const match of page.matchAll(new RegExp(SHUTDOWN.source, "gi"))) {
    const after = page.slice(match.index + match[0].length, match.index + match[0].length + 60);
    if (PART.test(after)) continue;
    const before = page.slice(Math.max(0, match.index - 60), match.index);
    // A subject other than the product ("the feature has been discontinued").
    if (/\b(?:feature|api|integration|plugin|plan|tier|version|app for|dashboard|endpoint|office|location)\s+(?:\S+\s+)?$/i.test(before)) continue;
    const start = Math.max(0, match.index - 80);
    const sentence = page.slice(start, match.index + match[0].length + 80).trim();
    // When the tool's name is known, the notice must be about it or about "we"/"this".
    // Pages often use the short name: "Acme" for "Acme Scan".
    const names = name ? [name, ...(name.split(/\s+/)[0].length >= 3 ? [name.split(/\s+/)[0]] : [])].map(escapeRegExp) : [];
    if (name && !new RegExp(`\\b(?:we|we're|our (?:company|product|service|platform|app)|this (?:product|service|platform|app)|${names.join("|")})\\b`, "i").test(before + match[0])) continue;
    return sentence;
  }
  return null;
}

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
