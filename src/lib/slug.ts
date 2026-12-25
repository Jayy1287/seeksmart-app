export function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
}

// Slugs in addresses are lowercase words joined by hyphens. Anything else (a null byte,
// a 5,000-character string) cannot name a record, so it is "not found" without a query;
// Postgres would reject a null byte with an error instead.
export function isSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}
