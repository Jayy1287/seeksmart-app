import { PublishStatus } from "@prisma/client";
import { resolveMediaUrl } from "@/lib/media";
import { prisma } from "@/lib/prisma";
import { isSlug } from "@/lib/slug";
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
  const [tools, total] = await Promise.all([
    prisma.tool.findMany({
      where,
      include: toolCardInclude,
      // Paged, so the order must be total: the slug breaks every tie, or pages
      // can repeat or skip tools.
      orderBy: [
        { isFeatured: "desc" },
        { topFit: "desc" },
        { isVerified: "desc" },
        { publishedAt: { sort: "desc", nulls: "last" } },
        { slug: "asc" }
      ],
      skip: (currentPage - 1) * take,
      take
    }),
    prisma.tool.count({ where })
  ]);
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

export async function listFeaturedTools(
  limit = 6
): Promise<PublicToolCard[]> {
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

export async function listTrendingTools(
  limit = 6
): Promise<PublicToolCard[]> {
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
  return tools.map((tool) => ({ ...tool, logoUrl: resolveMediaUrl(tool.logoUrl) }));
}
