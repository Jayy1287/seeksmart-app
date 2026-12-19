// How well a tool suits one use case. A null score means the tool is listed for
// the job but nobody has assessed it, so it must never be ranked or averaged.
type Fit = {
  fitScore: number | null;
  recommendationNote: string | null;
  bestFor: string | null;
  limitations: string | null;
  implementationNote?: string | null;
  pricingSuitability?: string | null;
};

// The first seed gave every fit one of two constant scores plus template text,
// always with this note. The clear_generated_fits migration removes those rows'
// values; this keeps a database that has not been migrated honest too.
const GENERATED_FIT_NOTE = "based on current curated use-case data";

export function withoutGeneratedFit<T extends Fit>(fit: T): T {
  if (!fit.recommendationNote?.includes(GENERATED_FIT_NOTE)) {
    return fit;
  }
  return {
    ...fit,
    fitScore: null,
    recommendationNote: null,
    bestFor: null,
    limitations: null,
    ...("implementationNote" in fit ? { implementationNote: null } : {}),
    ...("pricingSuitability" in fit ? { pricingSuitability: null } : {})
  };
}

export function isAssessed<T extends { fitScore: number | null }>(
  fit: T
): fit is T & { fitScore: number } {
  return fit.fitScore !== null;
}

/** Sorts best fit first and unassessed fits last. */
export function byFitScore(
  a: { fitScore: number | null } | undefined,
  b: { fitScore: number | null } | undefined
) {
  return (b?.fitScore ?? -1) - (a?.fitScore ?? -1);
}
