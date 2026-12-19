export type PricingType = "FREE" | "PAID" | "FREEMIUM";

export type PublishStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "PUBLISHED"
  | "REJECTED"
  | "ARCHIVED";

export type PublicCategory = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
};

export type PublicCategorySummary = PublicCategory & {
  toolCount: number;
};

export type PublicTaxonomyItem = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
};

export type PublicToolCard = {
  id: string;
  name: string;
  slug: string;
  shortDescription: string;
  websiteUrl: string;
  logoUrl: string | null;
  pricingType: PricingType;
  hasFreePlan: boolean;
  isVerified: boolean;
  isFeatured: boolean;
  topFit: number;
  category: PublicCategory;
};

export type ToolLikeState = {
  count: number | null;
  isLiked: boolean;
};

export type PublicToolCardWithLikeState = PublicToolCard & {
  like: ToolLikeState;
};

export type PublicToolDetail = PublicToolCard & {
  longDescription: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  pricingNote: string | null;
  startingPrice: number | null;
  bestFor: string | null;
  notFor: string | null;
  integrations: string[];
  vendor: string | null;
  screenshotUrl: string | null;
  contentUpdatedAt: string | null;
  edgeTypes: string[];
  edgeWhy: string | null;
  assistantInstead: string | null;
  audience: string[];
  regions: string[];
  regionNote: string | null;
  evidence: string | null;
  sources: string[];
  industries: Array<{ name: string; slug: string }>;
  features: PublicTaxonomyItem[];
  useCases: Array<
    PublicTaxonomyItem & {
      outcome: string | null;
      effortLevel: string;
      riskLevel: string;
      timeToValue: string | null;
      fitScore: number | null;
      recommendationNote: string | null;
      bestFor: string | null;
      limitations: string | null;
      implementationNote: string | null;
      pricingSuitability: string | null;
      opportunities: Array<{
        id: string;
        name: string;
        slug: string;
      }>;
    }
  >;
  alternatives: PublicToolCard[];
};

export type PublicToolSearchResult = {
  tools: PublicToolCard[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};
