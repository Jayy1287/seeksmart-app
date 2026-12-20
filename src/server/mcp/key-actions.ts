"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { assertRateLimit, RateLimitError } from "@/server/http/rate-limit";
import { MCP_KEY_LIMIT, MCP_KEY_NAME_MAX, parseExpiryDay, type McpKeySummary } from "@/shared/mcp-keys";
import { generateMcpKey, hashMcpKey } from "./key-format";
import { listMcpKeys } from "./keys";

const createInput = z.object({
  expiresOn: z.string(),
  name: z.string().trim().min(1).max(MCP_KEY_NAME_MAX)
});

// Both actions return the current list, so the page never waits for a refresh to
// show it. revalidatePath covers coming back to the page later.
type CreateMcpKeyResult = { error: string } | { key: string; keys: McpKeySummary[] };
type RevokeMcpKeyResult = { error: string } | { keys: McpKeySummary[] };

export async function createMcpKeyAction(input: {
  expiresOn: string;
  name: string;
}): Promise<CreateMcpKeyResult> {
  const userId = (await auth())?.user?.id;
  if (!userId) return { error: "Your session has ended. Sign in again." };

  const parsed = createInput.safeParse(input);
  if (!parsed.success) return { error: "Give the key a name." };

  const now = new Date();
  const expiresAt = parseExpiryDay(parsed.data.expiresOn, now);
  if (!expiresAt) return { error: "Choose an end date between today and six months from now." };

  try {
    assertRateLimit({ key: `mcp-key:${userId}`, limit: 20, windowMs: 60 * 60 * 1000 });
  } catch (error) {
    if (error instanceof RateLimitError) return { error: error.message };
    throw error;
  }

  const key = generateMcpKey();
  const created = await prisma.$transaction(async (tx) => {
    // Locks the account row, so two requests at once cannot both pass the limit.
    await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`;
    const active = await tx.mcpKey.count({ where: { expiresAt: { gt: now }, userId } });
    if (active >= MCP_KEY_LIMIT) return false;
    await tx.mcpKey.create({
      data: { createdAt: now, expiresAt, hint: key.slice(-4), keyHash: hashMcpKey(key), name: parsed.data.name, userId }
    });
    return true;
  });
  if (!created) return { error: `You can have ${MCP_KEY_LIMIT} active keys. Revoke one first.` };

  revalidatePath("/dashboard/keys");
  // The only time the key leaves the server.
  return { key, keys: await listMcpKeys(userId) };
}

export async function revokeMcpKeyAction(id: string): Promise<RevokeMcpKeyResult> {
  const userId = (await auth())?.user?.id;
  if (!userId) return { error: "Your session has ended. Sign in again." };

  // The user id in the filter stops anyone revoking someone else's key.
  await prisma.mcpKey.deleteMany({ where: { id: z.string().parse(id), userId } });
  revalidatePath("/dashboard/keys");
  return { keys: await listMcpKeys(userId) };
}
