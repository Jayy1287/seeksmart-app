import { prisma } from "@/lib/prisma";
import type { McpKeySummary } from "@/shared/mcp-keys";
import { hashMcpKey } from "./key-format";

const LAST_USED_STEP_MS = 60 * 60 * 1000;

const summaryFields = {
  createdAt: true,
  expiresAt: true,
  hint: true,
  id: true,
  lastUsedAt: true,
  name: true
} as const;

export async function listMcpKeys(userId: string): Promise<McpKeySummary[]> {
  const keys = await prisma.mcpKey.findMany({
    orderBy: { createdAt: "desc" },
    select: summaryFields,
    where: { userId }
  });
  const now = new Date();
  return keys.map((key) => ({
    ...key,
    createdAt: key.createdAt.toISOString(),
    expiresAt: key.expiresAt.toISOString(),
    isExpired: key.expiresAt <= now,
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null
  }));
}

/** Looked up on every request and never cached, so revoking takes effect at once. */
export async function findActiveMcpKey(key: string) {
  return prisma.mcpKey.findFirst({
    select: { id: true, lastUsedAt: true },
    where: { expiresAt: { gt: new Date() }, keyHash: hashMcpKey(key) }
  });
}

/** Records use at most once an hour, to keep one write out of most requests. */
export async function recordMcpKeyUse(key: { id: string; lastUsedAt: Date | null }) {
  const now = new Date();
  if (key.lastUsedAt && now.getTime() - key.lastUsedAt.getTime() < LAST_USED_STEP_MS) return;
  // updateMany: the key may have been revoked in the meantime.
  await prisma.mcpKey.updateMany({ data: { lastUsedAt: now }, where: { id: key.id } });
}
