// A careful reader of vendor pages. It names itself, honours robots.txt, sends one request
// at a time to any one site with a pause in between, gives up after a timeout, reads at most
// a few megabytes and never retries a refusal. The network call is passed in, so tests run
// without the internet.

import { isAllowed, parseRobots } from "./robots.mjs";
import { looksBlocked } from "./web.mjs";

export const BOT_TOKEN = "SeekSmartCatalogueCheck";
export const USER_AGENT = `${BOT_TOKEN}/1.0 (+https://www.seeksmart.in/methodology#rechecks)`;

/**
 * Outcomes:
 *   ok       the page answered and was read
 *   dead     the address does not exist (404, 410, or the domain no longer resolves)
 *   blocked  the site refused automated readers (401, 403, 429, a bot shield)
 *   robots   robots.txt asks us not to read it
 *   error    anything else: timeouts, server errors, broken certificates
 */
export function createFetcher({
  fetch = globalThis.fetch,
  concurrency = 6,
  hostDelayMs = 1500,
  timeoutMs = 20000,
  maxBytes = 3_000_000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
} = {}) {
  const robotsCache = new Map();
  const hostQueues = new Map();
  let active = 0;
  const waiting = [];

  async function slot(task) {
    if (active >= concurrency) await new Promise((resolve) => waiting.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  }

  // Requests to one host run one after another, with a pause between them.
  function onHost(host, task) {
    const previous = hostQueues.get(host) ?? Promise.resolve();
    const next = previous.then(async () => {
      try {
        return await slot(task);
      } finally {
        await sleep(hostDelayMs);
      }
    });
    hostQueues.set(host, next.catch(() => undefined));
    return next;
  }

  async function request(url, { asText = true } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "accept-language": "en;q=0.9,*;q=0.5"
        }
      });
      const contentType = response.headers.get("content-type") ?? "";
      // No content type at all is common on small sites; read those too.
      const readable = asText && (!contentType || /text\/|html|xml|json/i.test(contentType));
      const text = readable ? await readLimited(response, maxBytes) : "";
      if (!readable) await response.body?.cancel?.().catch(() => undefined);
      return { status: response.status, finalUrl: response.url || url, contentType, headers: response.headers, text };
    } finally {
      clearTimeout(timer);
    }
  }

  async function robotsFor(origin) {
    if (!robotsCache.has(origin)) {
      robotsCache.set(
        origin,
        (async () => {
          try {
            const result = await request(`${origin}/robots.txt`);
            // RFC 9309: a missing file allows everything; a server error means "assume no".
            if (result.status >= 500) return { disallowAll: true };
            if (result.status >= 400) return { groups: [] };
            return { groups: parseRobots(result.text) };
          } catch (error) {
            // A domain that no longer resolves is dead, not shy: say so for every page.
            if (errorCode(error) === "ENOTFOUND") return { dead: true };
            // Unreachable for another reason: RFC 9309 says assume complete disallow.
            return { disallowAll: true, unreachable: true };
          }
        })()
      );
    }
    return robotsCache.get(origin);
  }

  /** Reads one page and says what happened. Never throws. */
  async function get(url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return { url, outcome: "error", detail: "not a valid address" };
    }
    // www.acme.com and acme.com are one server: one queue, one pause between requests.
    return onHost(parsed.host.replace(/^www\./, ""), async () => {
      const robots = await robotsFor(parsed.origin);
      if (robots.dead) return { url, outcome: "dead", detail: "the domain no longer resolves" };
      if (robots.unreachable) {
        return { url, outcome: "error", detail: "robots.txt could not be read, so the site is left alone" };
      }
      if (robots.disallowAll || !isAllowed(robots.groups, BOT_TOKEN, parsed.pathname + parsed.search)) {
        return { url, outcome: "robots", detail: "robots.txt asks automated readers to stay out" };
      }
      for (let attempt = 1; ; attempt += 1) {
        try {
          const result = await request(url);
          return { url, ...classify(result) };
        } catch (error) {
          const code = errorCode(error);
          if (code === "ENOTFOUND") return { url, outcome: "dead", detail: "the domain no longer resolves" };
          // One more try for a timeout or a dropped connection; refusals are never retried.
          if (attempt < 2 && ["AbortError", "ECONNRESET", "UND_ERR_SOCKET", "EAI_AGAIN"].includes(code)) {
            await sleep(hostDelayMs * 2);
            continue;
          }
          return { url, outcome: "error", detail: describeError(code, error) };
        }
      }
    });
  }

  return { get };
}

// A timeout surfaces as a DOMException whose numeric `code` (20) would hide its name.
function errorCode(error) {
  if (error?.cause?.code) return error.cause.code;
  if (error?.name === "AbortError" || error?.name === "TimeoutError") return "AbortError";
  return error?.code ?? error?.name;
}

function classify({ status, finalUrl, contentType, headers, text }) {
  const base = { status, finalUrl, contentType, text };
  if (looksBlocked(status, headers, text)) return { ...base, outcome: "blocked", detail: `refused automated readers (${status})` };
  if (status === 404 || status === 410) return { ...base, outcome: "dead", detail: `page not found (${status})` };
  if (status >= 200 && status < 400) return { ...base, outcome: "ok" };
  return { ...base, outcome: "error", detail: `server answered ${status}` };
}

function describeError(code, error) {
  if (code === "AbortError") return "timed out";
  if (/CERT|SSL|TLS/i.test(String(code))) return "broken security certificate";
  return String(code ?? error?.message ?? "request failed").slice(0, 80);
}

async function readLimited(response, maxBytes) {
  if (!response.body?.getReader) return (await response.text()).slice(0, maxBytes);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks)).slice(0, maxBytes);
}
