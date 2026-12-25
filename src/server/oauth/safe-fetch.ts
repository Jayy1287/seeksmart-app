import { lookup } from "node:dns/promises";
import { get as httpsGet } from "node:https";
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
      (a === 192 && b === 0) ||
      (a === 198 && b === 51) ||
      (a === 203 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const lower = address.toLowerCase();
  if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
  return (
    lower === "::" || lower === "::1" ||
    lower.startsWith("64:ff9b:") || lower.startsWith("2001:db8:") ||
    lower.startsWith("fc") || lower.startsWith("fd") ||
    lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb") ||
    lower.startsWith("ff")
  );
}

async function resolvePublicHttpsUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new UnsafeUrlError("Not a URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    throw new UnsafeUrlError("Only plain https addresses are fetched.");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(hostname)
    ? [{ address: hostname, family: isIP(hostname) }]
    : await lookup(hostname, { all: true });
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new UnsafeUrlError("That address is not on the public internet.");
  }
  return { address: addresses[0], url };
}

export async function assertPublicHttpsUrl(value: string) {
  return (await resolvePublicHttpsUrl(value)).url;
}

/**
 * Fetches a small JSON document from a public https address. The connection goes
 * to the address that was checked: looking the name up a second time would let a
 * rebinding DNS server answer "public" first and "private" next.
 */
export async function fetchPublicJson(value: string): Promise<unknown> {
  const { address, url } = await resolvePublicHttpsUrl(value);
  const body = await new Promise<Buffer>((resolve, reject) => {
    const request = httpsGet(
      url,
      {
        headers: { accept: "application/json" },
        lookup: (_hostname, options, callback) => {
          if (typeof options === "object" && options?.all) {
            callback(null, [{ address: address.address, family: address.family }]);
          } else {
            callback(null, address.address, address.family);
          }
        },
        timeout: TIMEOUT_MS
      },
      (response) => {
        const status = response.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          // Redirects count as failures too: they could lead anywhere.
          response.resume();
          reject(new UnsafeUrlError(`The address answered ${status}.`));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.byteLength;
          if (size > MAX_BYTES) {
            request.destroy();
            reject(new UnsafeUrlError("The document is too large."));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => resolve(Buffer.concat(chunks)));
        response.on("error", reject);
      }
    );
    request.on("timeout", () => request.destroy(new UnsafeUrlError("The address took too long.")));
    request.on("error", (error) =>
      reject(error instanceof UnsafeUrlError ? error : new UnsafeUrlError("The address could not be reached."))
    );
  });
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new UnsafeUrlError("The document is not JSON.");
  }
}
