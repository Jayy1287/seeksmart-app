import { PublishStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasRichToolContent } from "@/server/tools/content-quality";
import { buildCatalogue, type Catalogue } from "./catalogue";

// The whole published catalogue is a few hundred rows that change rarely, so
// each server instance keeps one copy and answers every request from memory.
const SNAPSHOT_TTL_MS = 10 * 60 * 1000;
const RETRY_DELAY_MS = 30 * 1000;

let current: Catalogue | null = null;
let refreshAfter = 0;
let pending: Promise<Catalogue> | null = null;

export async function getCatalogue(): Promise<Catalogue> {
  if (current && Date.now() < refreshAfter) {
    return current;
  }
  pending ??= loadCatalogue()
    .then((catalogue) => {
      current = catalogue;
      refreshAfter = Date.now() + SNAPSHOT_TTL_MS;
      return catalogue;
    })
    .finally(() => {
      pending = null;
    });

  try {
    return await pending;
  } catch (error) {
    if (current) {
      // A stale catalogue beats an outage; try the database again shortly.
      console.error("Catalogue refresh failed, serving the previous copy.", error);
      refreshAfter = Date.now() + RETRY_DELAY_MS;
      return current;
    }
    throw error;
  }
}

// prisma/seed.ts links its 90 base tools to use cases with one of two constant
// scores and template text. The link is useful; the score is not a judgement.
const GENERATED_FIT_NOTE = "based on current curated use-case data";

const published = { status: PublishStatus.PUBLISHED };
const nameAndSlug = { select: { name: true, slug: true } } as const;

async function loadCatalogue(): Promise<Catalogue> {
  const [tools, useCases, opportunities, categories, industries, businessFunctions] =
    await Promise.all([
      prisma.tool.findMany({
        where: published,
        orderBy: [{ popularityScore: "desc" }, { name: "asc" }],
        select: {
          name: true,
          slug: true,
          shortDescription: true,
          longDescription: true,
          websiteUrl: true,
          vendor: true,
          pricingType: true,
          startingPrice: true,
          hasFreePlan: true,
          pricingNote: true,
          bestFor: true,
          notFor: true,
          integrations: true,
          contentUpdatedAt: true,
          category: nameAndSlug,
          toolFeatures: { select: { feature: { select: { name: true } } } },
          toolUseCases: {
            orderBy: { fitScore: "desc" },
            select: {
              fitScore: true,
              bestFor: true,
              limitations: true,
              implementationNote: true,
              recommendationNote: true,
              useCase: nameAndSlug
            }
          },
          sourceTools: { select: { alternativeTool: { select: { slug: true } } } }
        }
      }),
      prisma.useCase.findMany({
        orderBy: { name: "asc" },
        select: {
          name: true,
          slug: true,
          description: true,
          outcome: true,
          painPoints: true,
          requiredInputs: true,
          successMetrics: true,
          implementationSteps: true,
          effortLevel: true,
          riskLevel: true,
          timeToValue: true,
          businessFunction: nameAndSlug
        }
      }),
      prisma.opportunity.findMany({
        where: published,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: {
          name: true,
          slug: true,
          description: true,
          painPoint: true,
          expectedBenefit: true,
          startingPoint: true,
          effortLevel: true,
          riskLevel: true,
          timeToValue: true,
          successMetrics: true,
          businessFunction: nameAndSlug,
          industryOpportunities: {
            where: { industry: published },
            orderBy: { priority: "asc" },
            select: { priority: true, industry: nameAndSlug }
          },
          opportunityUseCases: {
            orderBy: { priority: "asc" },
            select: { useCase: nameAndSlug }
          }
        }
      }),
      prisma.category.findMany({ orderBy: { name: "asc" }, ...nameAndSlug }),
      prisma.industry.findMany({
        where: published,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        ...nameAndSlug
      }),
      prisma.businessFunction.findMany({
        where: published,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        ...nameAndSlug
      })
    ]);

  return buildCatalogue({
    businessFunctions,
    categories,
    industries,
    opportunities: opportunities.map(
      ({ industryOpportunities, opportunityUseCases, ...opportunity }) => ({
        ...opportunity,
        industries: industryOpportunities.map(({ industry, priority }) => ({
          ...industry,
          priority
        })),
        useCases: opportunityUseCases.map(({ useCase }) => useCase)
      })
    ),
    tools: tools.map(({ toolFeatures, toolUseCases, sourceTools, ...tool }) => ({
      ...tool,
      alternativeSlugs: sourceTools.map(({ alternativeTool }) => alternativeTool.slug),
      contentUpdatedAt: tool.contentUpdatedAt?.toISOString().slice(0, 10) ?? null,
      features: toolFeatures.map(({ feature }) => feature.name),
      isResearched: hasRichToolContent(tool),
      startingPrice: tool.startingPrice === null ? null : Number(tool.startingPrice),
      useCaseFits: toolUseCases.map(({ recommendationNote, ...fit }) =>
        recommendationNote?.includes(GENERATED_FIT_NOTE)
          ? {
              bestFor: null,
              fitScore: null,
              implementationNote: null,
              limitations: null,
              useCase: fit.useCase
            }
          : fit
      )
    })),
    useCases
  });
}
