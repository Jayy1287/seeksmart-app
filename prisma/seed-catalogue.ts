import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { type EffortLevel, PrismaClient, type PricingType, type RiskLevel } from "@prisma/client";
import { pricingSuitability } from "./base-fits";

// Loads catalogue/ into the database. Every step is an upsert and every tool is
// its own transaction, so an interrupted run is continued by running it again.
// The files win over edits made in the admin for the tools they describe; tools
// they do not mention are left alone.

type Levels = { effortLevel: EffortLevel; riskLevel: RiskLevel; timeToValue?: string };
type Term = {
  slug: string;
  name?: string;
  isNew: boolean;
  description?: string;
  startingPoint?: string;
  cautions?: string;
};
type Taxonomy = {
  categories: Term[];
  industries: Term[];
  businessFunctions: Term[];
  baselines: string[];
  useCases: Array<{
    slug: string;
    name: string;
    description: string;
    existing?: boolean;
    businessFunction?: string;
  }>;
};
type UseCaseDetail = Levels & {
  slug: string;
  outcome: string;
  painPoints: string[];
  requiredInputs: string[];
  successMetrics: string[];
  implementationSteps: string[];
  asks: string[];
};
type OpportunityRecord = Levels & {
  slug: string;
  name: string;
  description: string;
  painPoint: string;
  expectedBenefit: string;
  startingPoint: string;
  successMetrics: string[];
  businessFunction: string;
  industries: string[];
  useCases: string[];
};
type SliceRecord = { slice: string; useCases: UseCaseDetail[]; opportunities: OpportunityRecord[] };
type ToolRecord = {
  slug: string;
  name: string;
  vendor: string;
  websiteUrl: string;
  categorySlug: string;
  shortDescription: string;
  longDescription: string;
  edge: { types: string[]; why: string; assistantInstead: string };
  bestFor: string;
  notFor: string;
  audience: string[];
  industries: string[];
  regions: { availability: string[]; note?: string | null };
  pricingType: PricingType;
  hasFreePlan: boolean;
  startingPrice: number | null;
  pricingNote: string;
  integrations: string[];
  alternatives: string[];
  useCases: Array<{
    slug: string;
    fitScore: number;
    bestFor: string;
    limitations: string;
    implementationNote: string;
  }>;
  evidence: string;
  sources: string[];
  checkedAt: string;
};

const root = path.join(process.cwd(), "catalogue");
const readJson = <T>(file: string) => JSON.parse(readFileSync(file, "utf8")) as T;
const readFolder = <T>(folder: string) =>
  readdirSync(path.join(root, folder))
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => readJson<T>(path.join(root, folder, file)));

const prisma = new PrismaClient();

async function main() {
  // Refuses to load anything that breaks the standard.
  execFileSync(process.execPath, ["scripts/catalogue.mjs", "check"], { stdio: "inherit" });

  const taxonomy = readJson<Taxonomy>(path.join(root, "taxonomy.json"));
  const tools = readFolder<ToolRecord>("tools");
  const rejected = readFolder<{ slug: string }>("rejected");
  const slices = readFolder<SliceRecord>("slices");

  const { categoryIds, industryIds, functionIds } = await loadTerms(taxonomy);
  const useCaseIds = await loadUseCases(taxonomy, tools, slices, functionIds);

  for (const [index, tool] of tools.entries()) {
    await loadTool(tool, categoryIds, industryIds, useCaseIds);
    if ((index + 1) % 100 === 0) {
      console.log(`  ${index + 1}/${tools.length} tools`);
    }
  }

  // Archived, not deleted: people's saved tools and old links keep their record.
  const { count: archived } = await prisma.tool.updateMany({
    where: {
      slug: { in: [...rejected.map(({ slug }) => slug), ...taxonomy.baselines] },
      status: { not: "ARCHIVED" }
    },
    data: { status: "ARCHIVED", isFeatured: false }
  });

  const links = await loadAlternatives(tools);
  const opportunities = await loadOpportunities(slices, functionIds, industryIds, useCaseIds);

  console.log(
    `Loaded ${tools.length} tools, ${links} alternative links, ${useCaseIds.size} use cases, ` +
      `${opportunities} opportunities. Archived ${archived} tools.`
  );
}

async function loadTerms(taxonomy: Taxonomy) {
  for (const term of taxonomy.categories.filter(({ isNew }) => isNew)) {
    const data = {
      name: required(term.name, term.slug),
      description: term.description,
      metaTitle: `${term.name} AI tools`,
      metaDescription: term.description
    };
    await prisma.category.upsert({
      where: { slug: term.slug },
      create: { slug: term.slug, ...data },
      update: data
    });
  }
  for (const [index, term] of taxonomy.industries.entries()) {
    if (!term.isNew) continue;
    const data = {
      name: required(term.name, term.slug),
      description: term.description,
      startingPoint: term.startingPoint,
      cautions: term.cautions,
      sortOrder: index,
      metaTitle: `${term.name} AI roadmap`,
      metaDescription: term.description
    };
    await prisma.industry.upsert({
      where: { slug: term.slug },
      create: { slug: term.slug, ...data },
      update: data
    });
  }
  for (const [index, term] of taxonomy.businessFunctions.entries()) {
    if (!term.isNew) continue;
    const data = { name: required(term.name, term.slug), description: term.description, sortOrder: index };
    await prisma.businessFunction.upsert({
      where: { slug: term.slug },
      create: { slug: term.slug, ...data },
      update: data
    });
  }

  const select = { id: true, slug: true } as const;
  const [categories, industries, functions] = await Promise.all([
    prisma.category.findMany({ select }),
    prisma.industry.findMany({ select }),
    prisma.businessFunction.findMany({ select })
  ]);
  return {
    categoryIds: idMap(categories),
    industryIds: idMap(industries),
    functionIds: idMap(functions)
  };
}

async function loadUseCases(
  taxonomy: Taxonomy,
  tools: ToolRecord[],
  slices: SliceRecord[],
  functionIds: Map<string, string>
) {
  // The slice that owns a use case describes it; others may only add their tools.
  const details = new Map(slices.flatMap((slice) => slice.useCases.map((item) => [item.slug, item])));
  const used = new Set(tools.flatMap((tool) => tool.useCases.map(({ slug }) => slug)));

  for (const useCase of taxonomy.useCases) {
    // A use case without any tool would be an empty page.
    if (!used.has(useCase.slug)) continue;
    const detail = details.get(useCase.slug);
    const data = {
      name: useCase.name,
      description: useCase.description,
      ...(useCase.businessFunction
        ? { businessFunctionId: required(functionIds.get(useCase.businessFunction), useCase.businessFunction) }
        : {}),
      ...(detail
        ? {
            outcome: detail.outcome,
            painPoints: detail.painPoints,
            requiredInputs: detail.requiredInputs,
            successMetrics: detail.successMetrics,
            implementationSteps: detail.implementationSteps,
            effortLevel: detail.effortLevel,
            riskLevel: detail.riskLevel,
            timeToValue: detail.timeToValue,
            asks: detail.asks
          }
        : {})
    };
    await prisma.useCase.upsert({
      where: { slug: useCase.slug },
      create: { slug: useCase.slug, ...data },
      update: data
    });
  }
  return idMap(await prisma.useCase.findMany({ select: { id: true, slug: true } }));
}

async function loadTool(
  tool: ToolRecord,
  categoryIds: Map<string, string>,
  industryIds: Map<string, string>,
  useCaseIds: Map<string, string>
) {
  const data = {
    name: tool.name,
    vendor: tool.vendor,
    websiteUrl: tool.websiteUrl,
    categoryId: required(categoryIds.get(tool.categorySlug), tool.categorySlug),
    shortDescription: tool.shortDescription,
    longDescription: tool.longDescription,
    bestFor: tool.bestFor,
    notFor: tool.notFor,
    edgeTypes: tool.edge.types,
    edgeWhy: tool.edge.why,
    assistantInstead: tool.edge.assistantInstead,
    audience: tool.audience,
    regions: tool.regions.availability,
    regionNote: tool.regions.note ?? null,
    evidence: tool.evidence,
    sources: tool.sources,
    sourceUrl: tool.sources[0],
    pricingType: tool.pricingType,
    hasFreePlan: tool.hasFreePlan,
    startingPrice: tool.startingPrice,
    pricingNote: tool.pricingNote,
    integrations: tool.integrations,
    contentUpdatedAt: new Date(tool.checkedAt),
    topFit: Math.max(...tool.useCases.map(({ fitScore }) => fitScore)),
    // The catalogue check is the editorial check that the badge stands for.
    isVerified: true,
    status: "PUBLISHED" as const,
    metaTitle: `${tool.name} review, pricing, and alternatives`,
    metaDescription: tool.shortDescription.slice(0, 155)
  };
  const suitability = budgetFor(tool);

  await prisma.$transaction(async (tx) => {
    const { id: toolId } = await tx.tool.upsert({
      where: { slug: tool.slug },
      create: { slug: tool.slug, publishedAt: new Date(), ...data },
      update: data,
      select: { id: true }
    });
    await tx.toolUseCase.deleteMany({ where: { toolId } });
    await tx.toolUseCase.createMany({
      data: tool.useCases.map(({ slug, ...fit }) => ({
        toolId,
        useCaseId: required(useCaseIds.get(slug), slug),
        ...fit,
        recommendationNote: fit.bestFor,
        pricingSuitability: suitability
      }))
    });
    await tx.toolIndustry.deleteMany({ where: { toolId } });
    await tx.toolIndustry.createMany({
      data: tool.industries.map((slug) => ({
        toolId,
        industryId: required(industryIds.get(slug), slug)
      }))
    });
  });
}

/** A quote-only product sold to larger organisations never suits a small budget. */
function budgetFor(tool: ToolRecord) {
  const quoteOnly = tool.pricingType === "PAID" && !tool.hasFreePlan && tool.startingPrice === null;
  const sellsSmall = tool.audience.some((item) => item === "individual" || item === "small-team");
  return quoteOnly && !sellsSmall ? "flexible" : pricingSuitability(tool);
}

async function loadAlternatives(tools: ToolRecord[]) {
  const listed = await prisma.tool.findMany({
    where: { status: "PUBLISHED" },
    select: { id: true, slug: true, name: true }
  });
  const ids = new Map(listed.flatMap(({ id, slug, name }) => [[slug, id], [name.toLowerCase(), id]]));
  const loadedIds = tools.map(({ slug }) => required(ids.get(slug), slug));
  // An alternative we decided not to list has no page to link to.
  const links = tools.flatMap((tool) => {
    const toolId = required(ids.get(tool.slug), tool.slug);
    return tool.alternatives.flatMap((name) => {
      const alternativeToolId = ids.get(name.toLowerCase());
      return alternativeToolId && alternativeToolId !== toolId ? [{ toolId, alternativeToolId }] : [];
    });
  });
  await prisma.$transaction([
    prisma.toolAlternative.deleteMany({ where: { toolId: { in: loadedIds } } }),
    prisma.toolAlternative.createMany({ data: links, skipDuplicates: true })
  ]);
  return links.length;
}

async function loadOpportunities(
  slices: SliceRecord[],
  functionIds: Map<string, string>,
  industryIds: Map<string, string>,
  useCaseIds: Map<string, string>
) {
  const items = slices.flatMap((slice) => slice.opportunities);
  for (const [index, item] of items.entries()) {
    const data = {
      name: item.name,
      description: item.description,
      painPoint: item.painPoint,
      expectedBenefit: item.expectedBenefit,
      startingPoint: item.startingPoint,
      effortLevel: item.effortLevel,
      riskLevel: item.riskLevel,
      timeToValue: item.timeToValue,
      successMetrics: item.successMetrics,
      // After the hand-written opportunities from seed.ts.
      sortOrder: 100 + index,
      businessFunctionId: required(functionIds.get(item.businessFunction), item.businessFunction),
      metaTitle: `${item.name} AI opportunity`,
      metaDescription: item.description
    };
    await prisma.$transaction(async (tx) => {
      const { id: opportunityId } = await tx.opportunity.upsert({
        where: { slug: item.slug },
        create: { slug: item.slug, ...data },
        update: data,
        select: { id: true }
      });
      await tx.industryOpportunity.deleteMany({ where: { opportunityId } });
      await tx.industryOpportunity.createMany({
        data: item.industries.map((slug, priority) => ({
          opportunityId,
          industryId: required(industryIds.get(slug), slug),
          priority
        }))
      });
      await tx.opportunityUseCase.deleteMany({ where: { opportunityId } });
      await tx.opportunityUseCase.createMany({
        data: item.useCases.map((slug, priority) => ({
          opportunityId,
          useCaseId: required(useCaseIds.get(slug), slug),
          priority
        }))
      });
    });
  }
  return items.length;
}

function idMap(rows: Array<{ id: string; slug: string }>) {
  return new Map(rows.map(({ id, slug }) => [slug, id]));
}

function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new Error(`Missing catalogue reference: ${label}`);
  }
  return value;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
