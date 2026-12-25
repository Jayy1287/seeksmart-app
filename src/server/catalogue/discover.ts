import { UNKNOWN_REGION_POINTS, isOfferedIn, mayNotBeOffered } from "@/shared/catalogue";
import type { Catalogue, CatalogueTool, CatalogueUseCase } from "./catalogue";
import { searchIndex, tokenize } from "./search";

// Turns a problem in someone's own words into jobs AI can do, each with
// specialised tools. Deterministic and free to run: the caller may be a model,
// but this never calls one.

export type DiscoverInput = {
  problem?: string;
  industry?: string;
  region?: string;
  audience?: string;
  freeOnly?: boolean;
  useCaseLimit: number;
  toolLimit: number;
};

type UseCaseFit = CatalogueTool["useCaseFits"][number];

export type DiscoveredUseCase = {
  useCase: CatalogueUseCase;
  matchedTerms: string[];
  tools: Array<{ fit: UseCaseFit; madeForIndustry: boolean; tool: CatalogueTool }>;
};

/** Weight of evidence from a matching tool against a matching use case. */
const TOOL_VOTE = 0.6;
const INDUSTRY_BOOST = 1.35;
/** Below this share of the best match, a use case is noise. */
const RELEVANCE_FLOOR = 0.5;
/** Fit points added for a tool that matches the words, or is built for the industry. */
const WORD_POINTS = 15;
const INDUSTRY_POINTS = 10;

export function discover(catalogue: Catalogue, input: DiscoverInput): DiscoveredUseCase[] {
  const eligible = (tool: CatalogueTool) =>
    (!input.region || isOfferedIn(tool, input.region)) &&
    (!input.audience || tool.audience.length === 0 || tool.audience.includes(input.audience)) &&
    (!input.freeOnly || tool.hasFreePlan || tool.pricingType === "FREE") &&
    // Tools built only for other industries are the wrong answer.
    (!input.industry ||
      tool.industries.length === 0 ||
      tool.industries.some(({ slug }) => slug === input.industry));
  const madeForIndustry = (tool: CatalogueTool) =>
    Boolean(input.industry) && tool.industries.some(({ slug }) => slug === input.industry);

  // A problem made only of stop words ("how can we") says nothing: treat it as no
  // problem, so an industry still gets its own ranking.
  const problem = input.problem && tokenize(input.problem).length > 0 ? input.problem : undefined;
  const useCaseHits = problem ? searchIndex(catalogue.useCaseIndex, problem) : [];
  const toolHits = (problem ? searchIndex(catalogue.toolIndex, problem) : []).filter(
    ({ item }) => eligible(item)
  );
  const bestUseCase = useCaseHits[0]?.score ?? 1;
  const bestTool = toolHits[0]?.score ?? 1;
  const wordMatch = new Map(toolHits.map(({ item, score }) => [item.slug, score / bestTool]));

  const scores = new Map<string, number>();
  const terms = new Map<string, Set<string>>();
  const addTerms = (slug: string, words: string[]) => {
    const known = terms.get(slug) ?? new Set<string>();
    words.forEach((word) => known.add(word));
    terms.set(slug, known);
  };
  for (const { item, matchedTerms, score } of useCaseHits) {
    scores.set(item.slug, score / bestUseCase);
    addTerms(item.slug, matchedTerms);
  }
  // Each use case counts its best matching tool once, so large ones gain nothing.
  const votes = new Map<string, number>();
  for (const { item, matchedTerms, score } of toolHits) {
    for (const { fitScore, useCase } of item.useCaseFits) {
      if (fitScore === null) continue; // unassessed: no score to vote with
      const vote = (score / bestTool) * (fitScore / 100);
      if (vote > (votes.get(useCase.slug) ?? 0)) {
        votes.set(useCase.slug, vote);
        addTerms(useCase.slug, matchedTerms);
      }
    }
  }
  for (const [slug, vote] of votes) {
    scores.set(slug, (scores.get(slug) ?? 0) + TOOL_VOTE * vote);
  }

  if (input.industry) {
    const weights = industryWeights(catalogue, input.industry);
    if (problem) {
      for (const [slug, score] of scores) {
        scores.set(slug, weights.has(slug) ? score * INDUSTRY_BOOST : score);
      }
    } else {
      weights.forEach((weight, slug) => scores.set(slug, weight));
    }
  }

  const ranked = [...scores]
    .map(([slug, score]) => ({ score, useCase: catalogue.useCasesBySlug.get(slug) }))
    .sort((a, b) => b.score - a.score);
  const floor = problem ? (ranked[0]?.score ?? 0) * RELEVANCE_FLOOR : 0;

  const results: DiscoveredUseCase[] = [];
  for (const { score, useCase } of ranked) {
    if (results.length === input.useCaseLimit || score < floor) {
      break;
    }
    if (!useCase) {
      continue;
    }
    const tools = catalogue.tools
      .flatMap((tool) => {
        const fit = tool.useCaseFits.find((item) => item.useCase.slug === useCase.slug);
        return fit && eligible(tool) ? [{ fit, madeForIndustry: madeForIndustry(tool), tool }] : [];
      })
      .map((entry) => ({
        entry,
        rank:
          (entry.fit.fitScore ?? 0) +
          WORD_POINTS * (wordMatch.get(entry.tool.slug) ?? 0) +
          (entry.madeForIndustry ? INDUSTRY_POINTS : 0) -
          (mayNotBeOffered(entry.tool, input.region) ? UNKNOWN_REGION_POINTS : 0)
      }))
      .sort((a, b) => b.rank - a.rank)
      .slice(0, input.toolLimit)
      .map(({ entry }) => entry);
    if (tools.length > 0) {
      results.push({ matchedTerms: [...(terms.get(useCase.slug) ?? [])], tools, useCase });
    }
  }
  return results;
}

/** How much each use case matters in an industry: planned opportunities first, then tools built for it. */
function industryWeights(catalogue: Catalogue, industry: string) {
  const weights = new Map<string, number>();
  const add = (slug: string, value: number) => weights.set(slug, (weights.get(slug) ?? 0) + value);
  for (const opportunity of catalogue.opportunities) {
    const link = opportunity.industries.find(({ slug }) => slug === industry);
    if (link) {
      opportunity.useCases.forEach(({ slug }, index) => add(slug, 2 / (1 + link.priority + index)));
    }
  }
  for (const tool of catalogue.tools) {
    if (tool.industries.some(({ slug }) => slug === industry)) {
      // A tool made for one industry says more about it than one listed for five.
      // Unassessed fits carry no score, so they add no weight (no default score).
      tool.useCaseFits.forEach(({ fitScore, useCase }) => {
        if (fitScore !== null) add(useCase.slug, fitScore / 100 / tool.industries.length);
      });
    }
  }
  return weights;
}
