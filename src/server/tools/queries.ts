import { PublishStatus } from "@prisma/client";
import { resolveMediaUrl } from "@/lib/media";
import { prisma } from "@/lib/prisma";
import { isSlug } from "@/lib/slug";
import { orderBySlugs, rankedSlugs } from "@/server/catalogue/ranked-slugs";
import { getCatalogue } from "@/server/catalogue/snapshot";
import {
  toPublicToolCard,
  toPublicToolDetail,
  toolCardInclude,
  toolDetailInclude
} from "./mappers";
import type {
  PublicToolCard,
  PublicToolDetail,
  PublicToolSearchResult
} from "@/shared/domain";

type ListToolsInput = {
  query?: string;
  categorySlug?: string;
  pricingType?: "FREE" | "PAID" | "FREEMIUM";
  limit?: number;
  page?: number;
};

function buildPublishedToolsWhere({
  query,
  categorySlug,
  pricingType
}: Pick<ListToolsInput, "query" | "categorySlug" | "pricingType">) {
  return {
    status: PublishStatus.PUBLISHED,
    ...(pricingType ? { pricingType } : {}),
    ...(categorySlug ? { category: { slug: categorySlug } } : {}),
    ...(query
      ? {
          OR: [
            { name: { contains: query, mode: "insensitive" as const } },
            {
              shortDescription: {
                contains: query,
                mode: "insensitive" as const
              }
            },
            {
              longDescription: {
                contains: query,
                mode: "insensitive" as const
              }
            }
          ]
        }
      : {})
  };
}

// Paged, so the order must be total: the slug breaks every tie, or pages can
// repeat or skip tools.
const browseOrder = [
  { isFeatured: "desc" as const },
  { topFit: "desc" as const },
  { isVerified: "desc" as const },
  { publishedAt: { sort: "desc" as const, nulls: "last" as const } },
  { slug: "asc" as const }
];

type ToolsWhere = ReturnType<typeof buildPublishedToolsWhere>;

async function browseToolPage(where: ToolsWhere, skip: number, take: number) {
  const [tools, total] = await Promise.all([
    prisma.tool.findMany({
      where,
      include: toolCardInclude,
      orderBy: browseOrder,
      skip,
      take
    }),
    prisma.tool.count({ where })
  ]);
  return { tools, total };
}

/**
 * A text search ranks by relevance, so "chase unpaid invoices" finds tools
 * that mention any of its words, not only the exact phrase.
 */
async function rankedToolPage(
  query: string,
  where: ToolsWhere,
  filters: Pick<ListToolsInput, "categorySlug" | "pricingType">,
  skip: number,
  take: number
) {
  const [catalogue, substringMatches] = await Promise.all([
    getCatalogue(),
    prisma.tool.findMany({
      where,
      select: { slug: true },
      orderBy: browseOrder
    })
  ]);
  const slugs = rankedSlugs(
    catalogue.toolIndex,
    query,
    (tool) =>
      (!filters.categorySlug || tool.category.slug === filters.categorySlug) &&
      (!filters.pricingType || tool.pricingType === filters.pricingType),
    substringMatches.map(({ slug }) => slug)
  );
  const pageSlugs = slugs.slice(skip, skip + take);
  const rows = pageSlugs.length
    ? await prisma.tool.findMany({
        where: { status: PublishStatus.PUBLISHED, slug: { in: pageSlugs } },
        include: toolCardInclude
      })
    : [];
  return { tools: orderBySlugs(rows, pageSlugs), total: slugs.length };
}

export async function searchPublishedTools({
  query,
  categorySlug,
  pricingType,
  limit = 24,
  page = 1
}: ListToolsInput = {}): Promise<PublicToolSearchResult> {
  const take = Math.min(limit, 48);
  const currentPage = Math.max(page, 1);
  const where = buildPublishedToolsWhere({ query, categorySlug, pricingType });
  const skip = (currentPage - 1) * take;
  const { tools, total } = query?.trim()
    ? await rankedToolPage(
        query,
        where,
        { categorySlug, pricingType },
        skip,
        take
      )
    : await browseToolPage(where, skip, take);
  const totalPages = Math.max(Math.ceil(total / take), 1);

  return {
    tools: tools.map(toPublicToolCard),
    total,
    page: currentPage,
    limit: take,
    totalPages,
    hasNextPage: currentPage < totalPages,
    hasPreviousPage: currentPage > 1
  };
}

export async function listPublishedTools(
  input: ListToolsInput = {}
): Promise<PublicToolCard[]> {
  const result = await searchPublishedTools(input);
  return result.tools;
}

export async function listFeaturedTools(limit = 6): Promise<PublicToolCard[]> {
  const tools = await prisma.tool.findMany({
    where: {
      status: PublishStatus.PUBLISHED,
      isFeatured: true
    },
    include: toolCardInclude,
    orderBy: [
      { topFit: "desc" },
      { isVerified: "desc" },
      { publishedAt: { sort: "desc", nulls: "last" } },
      { slug: "asc" }
    ],
    take: Math.min(limit, 12)
  });

  return tools.map(toPublicToolCard);
}

export async function listTrendingTools(limit = 6): Promise<PublicToolCard[]> {
  const tools = await prisma.tool.findMany({
    where: {
      status: PublishStatus.PUBLISHED
    },
    include: toolCardInclude,
    orderBy: [
      { topFit: "desc" },
      { isFeatured: "desc" },
      { isVerified: "desc" },
      { slug: "asc" }
    ],
    take: Math.min(limit, 12)
  });

  return tools.map(toPublicToolCard);
}

export async function listRecentlyAddedTools(
  limit = 4
): Promise<PublicToolCard[]> {
  const tools = await prisma.tool.findMany({
    where: {
      status: PublishStatus.PUBLISHED
    },
    include: toolCardInclude,
    orderBy: [
      { publishedAt: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
      { slug: "asc" }
    ],
    take: Math.min(limit, 12)
  });

  return tools.map(toPublicToolCard);
}

export async function getPublishedToolBySlug(
  slug: string
): Promise<PublicToolDetail | null> {
  if (!isSlug(slug)) return null;
  const tool = await prisma.tool.findFirst({
    where: {
      slug,
      status: PublishStatus.PUBLISHED
    },
    include: toolDetailInclude
  });

  if (!tool) {
    return null;
  }

  return toPublicToolDetail(tool);
}

// Where an old link to a removed tool should lead: its category while that still
// lists tools, otherwise the discovery page. Null means the tool never existed.
export async function getArchivedToolDestination(
  slug: string
): Promise<string | null> {
  const tool = await prisma.tool.findFirst({
    where: { slug, status: PublishStatus.ARCHIVED },
    select: {
      category: {
        select: {
          slug: true,
          _count: {
            select: { tools: { where: { status: PublishStatus.PUBLISHED } } }
          }
        }
      }
    }
  });

  if (!tool) {
    return null;
  }

  return tool.category._count.tools > 0
    ? `/categories/${tool.category.slug}`
    : "/discover";
}

// Lightweight list for the homepage logo marquee: top tools that have a logo.
export async function listToolLogos(limit = 36) {
  const tools = await prisma.tool.findMany({
    where: {
      status: PublishStatus.PUBLISHED,
      logoUrl: { not: null }
    },
    select: { name: true, slug: true, logoUrl: true },
    orderBy: [{ topFit: "desc" }, { name: "asc" }],
    take: Math.min(limit, 60)
  });
  return tools.map((tool) => ({
    ...tool,
    logoUrl: resolveMediaUrl(tool.logoUrl)
  }));
}
