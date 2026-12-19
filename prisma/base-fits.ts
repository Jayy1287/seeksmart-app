import { readFileSync } from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

// Researched fits for the 90 tools in seed.ts (prisma/data/base-tool-fits.json).
// Their mappings used to carry constant scores; these replace them, and remove
// the mappings the vendor's own pages do not support.

const sentence = z.string().trim().min(20).max(240);

export const baseToolFitsSchema = z.array(
  z.strictObject({
    slug: z.string().min(1),
    checkedAt: z.iso.date(),
    sources: z.array(z.url({ protocol: /^https$/ })).min(1),
    /** Rebrands, shutdowns or weak sourcing an editor should know about. */
    note: z.string().optional(),
    useCases: z.array(
      z.strictObject({
        slug: z.string().min(1),
        fitScore: z.number().int().min(40).max(98),
        bestFor: sentence,
        limitations: sentence,
        implementationNote: sentence
      })
    ),
    removed: z.array(z.strictObject({ slug: z.string().min(1), reason: sentence }))
  })
);

export function readBaseToolFits() {
  const file = path.join(process.cwd(), "prisma", "data", "base-tool-fits.json");
  return baseToolFitsSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

/** Idempotent. Touches only the mappings named in the data file. */
export async function applyBaseToolFits(prisma: PrismaClient) {
  const entries = readBaseToolFits();
  const [tools, useCases] = await Promise.all([
    prisma.tool.findMany({
      where: { slug: { in: entries.map((entry) => entry.slug) } },
      select: { id: true, slug: true, pricingType: true, hasFreePlan: true, startingPrice: true }
    }),
    prisma.useCase.findMany({ select: { id: true, slug: true } })
  ]);
  const toolBySlug = new Map(tools.map((tool) => [tool.slug, tool]));
  const useCaseIdBySlug = new Map(useCases.map((useCase) => [useCase.slug, useCase.id]));

  function findUseCaseId(slug: string) {
    const id = useCaseIdBySlug.get(slug);
    if (!id) {
      throw new Error(`Unknown use case in base-tool-fits.json: ${slug}`);
    }
    return id;
  }

  const writes = [];
  let assessed = 0;
  let removed = 0;
  for (const entry of entries) {
    const tool = toolBySlug.get(entry.slug);
    if (!tool) {
      console.warn(`Skipping ${entry.slug}: not in the database`);
      continue;
    }
    for (const { slug, ...fit } of entry.useCases) {
      const ids = { toolId: tool.id, useCaseId: findUseCaseId(slug) };
      const data = {
        ...fit,
        recommendationNote: fit.bestFor,
        pricingSuitability: pricingSuitability({
          ...tool,
          startingPrice: tool.startingPrice === null ? null : Number(tool.startingPrice)
        })
      };
      writes.push(
        prisma.toolUseCase.upsert({
          where: { toolId_useCaseId: ids },
          create: { ...ids, ...data },
          update: data
        })
      );
      assessed += 1;
    }
    if (entry.removed.length > 0) {
      writes.push(
        prisma.toolUseCase.deleteMany({
          where: {
            toolId: tool.id,
            useCaseId: { in: entry.removed.map(({ slug }) => findUseCaseId(slug)) }
          }
        })
      );
      removed += entry.removed.length;
    }
  }

  await prisma.$transaction(writes);
  await refreshTopFit(prisma);
  return { assessed, removed };
}

/** Call after changing fits: lists sort by this copy of the best score. */
export async function refreshTopFit(prisma: Pick<PrismaClient, "$executeRaw">, toolId?: string) {
  await prisma.$executeRaw`
    UPDATE "tools"
    SET "popularity_score" = COALESCE(
      (SELECT MAX("fit_score") FROM "tool_use_cases" WHERE "tool_use_cases"."tool_id" = "tools"."id"),
      0
    )
    WHERE ${toolId ?? null}::text IS NULL OR "id" = ${toolId ?? null}`;
}

/** The audit budget range a tool suits; scoring.ts matches on these words. */
export function pricingSuitability(tool: {
  pricingType: string;
  hasFreePlan: boolean;
  startingPrice: number | null;
}) {
  if (tool.pricingType === "FREE" || tool.hasFreePlan) {
    return "low";
  }
  return (tool.startingPrice ?? 0) > 100 ? "flexible" : "moderate";
}
