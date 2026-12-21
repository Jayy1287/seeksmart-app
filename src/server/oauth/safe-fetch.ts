import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Client metadata documents and key sets are fetched from addresses an app gives
// us. Only public https servers, no redirects, small and quick, so nobody can
// point the server at its own network.

const MAX_BYTES = 32 * 1024;
const TIMEOUT_MS = 5000;

export class UnsafeUrlError extends Error {}

function isPrivateAddress(address: string) {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const lower = address.toLowerCase();
  if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
  return (
    lower === "::" || lower === "::1" ||
    lower.startsWith("fc") || lower.startsWith("fd") ||
    lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb") ||
    lower.startsWith("ff")
  );
}

export async function assertPublicHttpsUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new UnsafeUrlError("Not a URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    throw new UnsafeUrlError("Only plain https addresses are fetched.");
  }
  const addresses = isIP(url.hostname) ? [{ address: url.hostname }] : await lookup(url.hostname, { all: true });
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new UnsafeUrlError("That address is not on the public internet.");
  }
  return url;
}

export async function fetchPublicJson(value: string): Promise<unknown> {
  const url = await assertPublicHttpsUrl(value);
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok || !response.body) throw new UnsafeUrlError(`The address answered ${response.status}.`);

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    size += chunk.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new UnsafeUrlError("The document is too large.");
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new UnsafeUrlError("The document is not JSON.");
  }
}
