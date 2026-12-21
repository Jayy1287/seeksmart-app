"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@/auth";
import type { OAuthConnectionSummary } from "@/shared/oauth";
import { oauthOriginFromHeaders } from "./endpoints";
import { decideAuthorization, listConnections, revokeConnection } from "./flow";

type DecideResult = { error: string } | { redirectTo: string };

/**
 * Allow or Cancel on the consent page. Returns the address to send the browser to;
 * the page navigates there itself, because the site's form-action policy only
 * lets forms post to SeekSmart.
 */
export async function decideAuthorizationAction(input: { id: string; approve: boolean }): Promise<DecideResult> {
  const userId = (await auth())?.user?.id;
  if (!userId) return { error: "Your session has ended. Sign in again." };
  const { approve, id } = z.object({ approve: z.boolean(), id: z.string().max(64) }).parse(input);

  const redirectTo = await decideAuthorization(id, userId, approve, oauthOriginFromHeaders(await headers()));
  if (!redirectTo) return { error: "This request has expired or was already answered. Start again from your app." };
  if (approve) revalidatePath("/dashboard/keys");
  return { redirectTo };
}

type ConnectionsResult = { error: string } | { connections: OAuthConnectionSummary[] };

export async function revokeConnectionAction(id: string): Promise<ConnectionsResult> {
  const userId = (await auth())?.user?.id;
  if (!userId) return { error: "Your session has ended. Sign in again." };
  await revokeConnection(userId, z.string().max(64).parse(id));
  revalidatePath("/dashboard/keys");
  return { connections: await listConnections(userId) };
}
