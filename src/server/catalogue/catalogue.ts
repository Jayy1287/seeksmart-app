import { buildSearchIndex, type SearchIndex } from "./search";

export type NamedRef = { name: string; slug: string };

export type CatalogueTool = {
  name: string;
  slug: string;
  shortDescription: string;
  longDescription: string | null;
  websiteUrl: string;
  vendor: string | null;
  category: NamedRef;
  pricingType: "FREE" | "PAID" | "FREEMIUM";
  startingPrice: number | null;
  hasFreePlan: boolean;
  pricingNote: string | null;
  bestFor: string | null;
  notFor: string | null;
  integrations: string[];
  features: string[];
  /** Date the write-up and pricing were last checked, YYYY-MM-DD. */
  contentUpdatedAt: string | null;
  /** False for base entries that only have a short description. */
  isResearched: boolean;
  useCaseFits: Array<{
    /** Null when nobody has assessed the tool for this use case. */
    fitScore: number | null;
    bestFor: string | null;
    limitations: string | null;
    implementationNote: string | null;
    useCase: NamedRef;
  }>;
  alternativeSlugs: string[];
};

export type CatalogueUseCase = NamedRef & {
  description: string | null;
  outcome: string | null;
  painPoints: string[];
  requiredInputs: string[];
  successMetrics: string[];
  implementationSteps: string[];
  effortLevel: string;
  riskLevel: string;
  timeToValue: string | null;
  businessFunction: NamedRef | null;
};

export type CatalogueOpportunity = NamedRef & {
  description: string | null;
  painPoint: string | null;
  expectedBenefit: string | null;
  startingPoint: string | null;
  effortLevel: string;
  riskLevel: string;
  timeToValue: string | null;
  successMetrics: string[];
  businessFunction: NamedRef | null;
  industries: Array<NamedRef & { priority: number }>;
  useCases: NamedRef[];
};

export type CatalogueData = {
  tools: CatalogueTool[];
  useCases: CatalogueUseCase[];
  opportunities: CatalogueOpportunity[];
  categories: NamedRef[];
  industries: NamedRef[];
  businessFunctions: NamedRef[];
};

export type Catalogue = CatalogueData & {
  toolsBySlug: Map<string, CatalogueTool>;
  useCasesBySlug: Map<string, CatalogueUseCase>;
  toolIndex: SearchIndex<CatalogueTool>;
  useCaseIndex: SearchIndex<CatalogueUseCase>;
  opportunityIndex: SearchIndex<CatalogueOpportunity>;
};

export function buildCatalogue(data: CatalogueData): Catalogue {
  return {
    ...data,
    toolsBySlug: new Map(data.tools.map((tool) => [tool.slug, tool])),
    useCasesBySlug: new Map(data.useCases.map((useCase) => [useCase.slug, useCase])),
    // notFor and limitations are left out on purpose: they name the jobs a
    // tool is bad at, so matching on them would recommend the wrong tool.
    toolIndex: buildSearchIndex(data.tools, (tool) => [
      { text: tool.name, weight: 4 },
      { text: tool.category.name, weight: 2 },
      { text: tool.shortDescription, weight: 2 },
      { text: tool.bestFor, weight: 2 },
      { text: tool.useCaseFits.map((fit) => fit.useCase.name).join(" "), weight: 2 },
      { text: tool.useCaseFits.map((fit) => fit.bestFor ?? "").join(" "), weight: 1 },
      { text: tool.features.join(" "), weight: 1 },
      { text: tool.integrations.join(" "), weight: 1 },
      { text: tool.vendor, weight: 1 },
      { text: tool.longDescription, weight: 1 }
    ]),
    useCaseIndex: buildSearchIndex(data.useCases, (useCase) => [
      { text: useCase.name, weight: 4 },
      { text: useCase.painPoints.join(" "), weight: 2 },
      { text: useCase.description, weight: 2 },
      { text: useCase.outcome, weight: 2 },
      { text: useCase.businessFunction?.name, weight: 1 },
      { text: useCase.requiredInputs.join(" "), weight: 1 },
      { text: useCase.implementationSteps.join(" "), weight: 1 }
    ]),
    opportunityIndex: buildSearchIndex(data.opportunities, (opportunity) => [
      { text: opportunity.name, weight: 4 },
      { text: opportunity.painPoint, weight: 3 },
      { text: opportunity.description, weight: 2 },
      { text: opportunity.expectedBenefit, weight: 2 },
      { text: opportunity.useCases.map((useCase) => useCase.name).join(" "), weight: 1 },
      { text: opportunity.businessFunction?.name, weight: 1 }
    ])
  };
}
