// Fixed vocabularies of the catalogue. The same slugs are in
// catalogue/taxonomy.json; test:catalogue checks that the two agree.

export const REGIONS = {
  global: "Available worldwide",
  "north-america": "United States and Canada",
  "latin-america": "Latin America",
  "uk-ireland": "UK and Ireland",
  europe: "EU and wider Europe",
  "middle-east-north-africa": "Middle East and North Africa",
  "sub-saharan-africa": "Sub-Saharan Africa",
  "south-asia": "India and South Asia",
  "southeast-asia": "Southeast Asia",
  "east-asia": "China, Japan, Korea, Taiwan",
  "australia-nz": "Australia and New Zealand"
} as const;

/** What a tool has that a general assistant such as ChatGPT or Claude lacks. */
export const EDGES = {
  "proprietary-data": "Data an assistant does not have",
  "specialised-model": "A model trained for this job",
  "acts-in-systems": "Does the work inside your systems",
  "real-world-input": "Works from cameras, sensors or live calls",
  regulated: "Cleared or certified for regulated work",
  "professional-output": "Produces files professionals use",
  "runs-continuously": "Keeps running without being asked"
} as const;

export const AUDIENCES = {
  individual: "Individuals",
  "small-team": "Small teams",
  "mid-market": "Mid-size companies",
  enterprise: "Large organisations"
} as const;

export type RegionSlug = keyof typeof REGIONS;
export type EdgeSlug = keyof typeof EDGES;
export type AudienceSlug = keyof typeof AUDIENCES;

export function keysOf<T extends string>(record: Record<T, unknown>) {
  return Object.keys(record) as [T, ...T[]];
}

/** No recorded region means nobody checked, so the tool is not ruled out. */
export function isOfferedIn(tool: { regions: string[] }, region: string) {
  return tool.regions.length === 0 || tool.regions.includes("global") || tool.regions.includes(region);
}

/** Fit points taken off a tool sold only in some regions while the person's region is unknown. */
export const UNKNOWN_REGION_POINTS = 12;

export function mayNotBeOffered(tool: { regions: string[] }, region: string | undefined) {
  return !region && tool.regions.length > 0 && !tool.regions.includes("global");
}
