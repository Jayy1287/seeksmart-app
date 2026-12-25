import { NextResponse } from "next/server";
import { PublishStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { playbooks } from "@/lib/platform-content";
import { rankedSlugs } from "@/server/catalogue/ranked-slugs";
import { getCatalogue } from "@/server/catalogue/snapshot";
import {
  assertRateLimit,
  getClientIp,
  RateLimitError
} from "@/server/http/rate-limit";
import type {
  CommandSearchGroup,
  CommandSearchItem,
  CommandSearchResponse
} from "@/shared/command-search";

const maxItemsPerGroup = 5;

export async function GET(request: Request) {
  try {
    assertRateLimit({
      key: `command-search:${getClientIp(request)}`,
      limit: 120,
      windowMs: 60 * 1000
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { groups: [] } satisfies CommandSearchResponse,
        {
          status: 429,
          headers: {
            "Retry-After": String(error.retryAfterSeconds)
          }
        }
      );
    }

    throw error;
  }

  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q")?.trim() ?? "").slice(0, 120);

  if (query.length < 2) {
    return NextResponse.json({ groups: [] } satisfies CommandSearchResponse);
  }

  const textFilter = {
    contains: query,
    mode: "insensitive" as const
  };

  const [
    catalogue,
    substringTools,
    substringUseCases,
    industries,
    substringOpportunities
  ] = await Promise.all([
    getCatalogue(),
    prisma.tool.findMany({
      where: {
        status: PublishStatus.PUBLISHED,
        OR: [
          { name: textFilter },
          { shortDescription: textFilter },
          { longDescription: textFilter }
        ]
      },
      select: {
        id: true,
        name: true,
        shortDescription: true,
        slug: true
      },
      orderBy: [
        { isFeatured: "desc" },
        { topFit: "desc" },
        { isVerified: "desc" }
      ],
      take: maxItemsPerGroup
    }),
    prisma.useCase.findMany({
      where: {
        OR: [
          { name: textFilter },
          { description: textFilter },
          { outcome: textFilter }
        ]
      },
      select: {
        description: true,
        id: true,
        name: true,
        outcome: true,
        slug: true
      },
      orderBy: { name: "asc" },
      take: maxItemsPerGroup
    }),
    prisma.industry.findMany({
      where: {
        status: PublishStatus.PUBLISHED,
        OR: [
          { name: textFilter },
          { description: textFilter },
          { startingPoint: textFilter }
        ]
      },
      select: {
        description: true,
        id: true,
        name: true,
        slug: true
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      take: maxItemsPerGroup
    }),
    prisma.opportunity.findMany({
      where: {
        status: PublishStatus.PUBLISHED,
        OR: [
          { name: textFilter },
          { description: textFilter },
          { painPoint: textFilter },
          { expectedBenefit: textFilter }
        ]
      },
      select: {
        description: true,
        expectedBenefit: true,
        id: true,
        name: true,
        slug: true
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      take: maxItemsPerGroup
    })
  ]);

  // Ranked matches from the catalogue index come first, so a phrase finds
  // results that share any of its words; substring matches from the database
  // fill in anything newer than the cached index.
  const topSlugs = <T extends { slug: string }>(
    index: Parameters<typeof rankedSlugs<T>>[0],
    rows: Array<{ slug: string }>
  ) =>
    rankedSlugs(
      index,
      query,
      () => true,
      rows.map((row) => row.slug)
    ).slice(0, maxItemsPerGroup);
  const pickRows = <
    Indexed extends { slug: string },
    Row extends { slug: string }
  >(
    slugs: string[],
    indexed: Map<string, Indexed>,
    rows: Row[]
  ) => {
    const rowsBySlug = new Map(rows.map((row) => [row.slug, row]));
    return slugs.flatMap((slug) => {
      const item = indexed.get(slug) ?? rowsBySlug.get(slug);
      return item ? [item] : [];
    });
  };

  const tools = pickRows(
    topSlugs(catalogue.toolIndex, substringTools),
    catalogue.toolsBySlug,
    substringTools
  );
  const useCases = pickRows(
    topSlugs(catalogue.useCaseIndex, substringUseCases),
    catalogue.useCasesBySlug,
    substringUseCases
  );
  const opportunities = pickRows(
    topSlugs(catalogue.opportunityIndex, substringOpportunities),
    new Map(catalogue.opportunities.map((item) => [item.slug, item])),
    substringOpportunities
  );

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const playbookItems = playbooks
    .filter((playbook) => {
      const text = [playbook.title, playbook.description, playbook.outcome]
        .join(" ")
        .toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .slice(0, maxItemsPerGroup)
    .map(
      (playbook): CommandSearchItem => ({
        description: playbook.description,
        href: `/playbooks/${playbook.slug}`,
        id: playbook.slug,
        label: playbook.title,
        type: "playbook"
      })
    );

  const groups: CommandSearchGroup[] = [
    {
      heading: "Tools",
      items: tools.map(
        (tool): CommandSearchItem => ({
          description: tool.shortDescription,
          href: `/tools/${tool.slug}`,
          id: tool.slug,
          label: tool.name,
          type: "tool"
        })
      )
    },
    {
      heading: "Use Cases",
      items: useCases.map(
        (useCase): CommandSearchItem => ({
          description: useCase.outcome ?? useCase.description,
          href: `/use-cases/${useCase.slug}`,
          id: useCase.slug,
          label: useCase.name,
          type: "use-case"
        })
      )
    },
    {
      heading: "Industries",
      items: industries.map(
        (industry): CommandSearchItem => ({
          description: industry.description,
          href: `/industries/${industry.slug}`,
          id: industry.id,
          label: industry.name,
          type: "industry"
        })
      )
    },
    {
      heading: "Opportunities",
      items: opportunities.map(
        (opportunity): CommandSearchItem => ({
          description: opportunity.expectedBenefit ?? opportunity.description,
          href: `/opportunities/${opportunity.slug}`,
          id: opportunity.slug,
          label: opportunity.name,
          type: "opportunity"
        })
      )
    },
    {
      heading: "Playbooks",
      items: playbookItems
    }
  ].filter((group) => group.items.length > 0);

  return NextResponse.json({ groups } satisfies CommandSearchResponse);
}
