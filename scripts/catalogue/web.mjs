// Reading vendor pages without a browser: turn HTML into text, pull out the prices on it,
// and recognise pages that block automated readers. No network access happens here, so
// everything in this file is covered by plain unit tests.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", euro: "€", pound: "£", yen: "¥" };

/** Visible text of an HTML page, with scripts, styles and markup removed. */
export function htmlToText(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code) => {
      if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? match;
      const value = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value < 0x110000 ? String.fromCodePoint(value) : match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** The page title, used in reports to show what a moved address now leads to. */
export function pageTitle(html) {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html));
  return match ? htmlToText(match[1]).slice(0, 120) : null;
}

const SYMBOL = String.raw`(?:US\$|A\$|C\$|NZ\$|S\$|HK\$|R\$|Rs\.?|[$€£¥₹₩₽₺₪฿₫])`;
const CODE = String.raw`(?:USD|EUR|GBP|INR|JPY|AUD|CAD|CHF|SGD|NZD|HKD|SEK|NOK|DKK|PLN|BRL|MXN|ZAR|AED|KRW|CNY|IDR|MYR|PHP|THB|VND|TRY|ILS)`;
const NUMBER = String.raw`\d{1,3}(?:[,.\u00a0\u202f ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
// "$8K" and "$1.5M" are common on price pages for larger plans. The suffix must end the
// word, so "$8 monthly" is not read as eight million.
const SUFFIX = String.raw`(?:\s?([kKmM])(?![A-Za-z]))?`;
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
  const labels = String(host).toLowerCase().replace(/\.$/, "").split(".");
  if (labels.length <= 2) return labels.join(".");
  const lastTwo = labels.slice(-2).join(".");
  return SECOND_LEVELS.has(lastTwo) ? labels.slice(-3).join(".") : lastTwo;
}

/** Whether an address is probably the vendor's price page. */
export function looksLikePricingUrl(url) {
  try {
    const { pathname, search } = new URL(url);
    return /pric|plan|tarif|preis|prijs|prezz|precio|preco|cost|buy|abonn|subscri|kakaku|ryokin|fee/i.test(pathname + search);
  } catch {
    return false;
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

/** The sentence announcing a shutdown, if the page has one. */
export function shutdownNotice(text) {
  const match = SHUTDOWN.exec(String(text));
  if (!match) return null;
  const start = Math.max(0, match.index - 80);
  return String(text).slice(start, match.index + match[0].length + 80).trim();
}
