// A redirect target taken from a request must stay on this site. Checking that it
// starts with "/" is not enough: browsers read "/\evil.com" and "/<tab>/evil.com"
// as "//evil.com". So the value is resolved against a placeholder origin and
// accepted only if it is still on that origin.
const PLACEHOLDER_ORIGIN = "https://seeksmart.invalid";

export function safeLocalPath(value: string | null | undefined, fallback = "/dashboard") {
  if (!value || value.length > 500 || !value.startsWith("/")) return fallback;
  // Backslashes and control characters have no place in our own paths.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;

  let url: URL;
  try {
    url = new URL(value, PLACEHOLDER_ORIGIN);
  } catch {
    return fallback;
  }

  if (url.origin !== PLACEHOLDER_ORIGIN) return fallback;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
