import { prisma } from "@/lib/prisma";
import {
  ACCESS_TOKEN_SECONDS,
  CONNECTION_DAYS,
  OAUTH_SCOPE,
  REFRESH_TOKEN_DAYS,
  REQUEST_MINUTES,
  type OAuthConnectionSummary
} from "@/shared/oauth";
import { clientPublisher, getClient, OAuthError, type OAuthClientRecord } from "./clients";
import { endpoints } from "./endpoints";
import {
  generateId,
  generateToken,
  hashToken,
  isPkceChallenge,
  redirectLabel,
  redirectUriMatches,
  sameResource,
  verifyPkce,
  withParams
} from "./format";

// The authorization code flow with PKCE (OAuth 2.1), as the MCP spec asks:
// 1. /oauth/authorize checks the app and stores the request, then sends the
//    person to the consent page (short URL, so the login return address fits).
// 2. On approval the request gets a one-time code and the browser goes back to the app.
// 3. The app swaps the code (plus the PKCE verifier) at /oauth/token for an access
//    token (an hour) and a refresh token (swapped on every use).
// Only hashes of codes and tokens are stored, as with keys.

const DAY_MS = 24 * 60 * 60 * 1000;
/** A refresh token used twice within this window is a retry, not a leak. */
const RETRY_GRACE_MS = 60 * 1000;
const LAST_USED_STEP_MS = 60 * 60 * 1000;

/** Problems that cannot be sent back to the app, because the app itself is in doubt. */
export class AuthorizePageError extends Error {
  constructor(readonly reason: "unknown-app" | "wrong-return-address") {
    super(reason);
  }
}

/** The redirect back to the app after a problem or a refusal, with `iss` (RFC 9207). */
function errorRedirect(redirectUri: string, issuer: string, state: string | null, error: string, description: string) {
  return withParams(redirectUri, { error, error_description: description, iss: issuer, state });
}

/** Step 1. Returns where to send the browser next. */
export async function startAuthorization(params: URLSearchParams, origin: string) {
  const urls = endpoints(origin);
  const clientId = params.get("client_id") ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  const state = params.get("state");

  const client = await getClient(clientId);
  if (!client) throw new AuthorizePageError("unknown-app");
  if (!redirectUri || !redirectUriMatches(client.redirectUris, redirectUri)) {
    throw new AuthorizePageError("wrong-return-address");
  }

  const fail = (error: string, description: string) =>
    errorRedirect(redirectUri, urls.issuer, state, error, description);
  if (params.get("response_type") !== "code") return fail("unsupported_response_type", "Use response_type=code.");
  const challenge = params.get("code_challenge") ?? "";
  if (params.get("code_challenge_method") !== "S256" || !isPkceChallenge(challenge)) {
    return fail("invalid_request", "PKCE with S256 is required.");
  }
  const resource = params.get("resource");
  if (resource && !sameResource(resource, urls.resource)) {
    return fail("invalid_target", `This server only issues tokens for ${urls.resource}.`);
  }
  if (state && state.length > 1000) return fail("invalid_request", "The state is too long.");

  const now = new Date();
  // Housekeeping: forget requests that were never finished.
  await prisma.oAuthRequest.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - DAY_MS) } } });
  const request = await prisma.oAuthRequest.create({
    data: {
      clientId: client.id,
      codeChallenge: challenge,
      expiresAt: new Date(now.getTime() + REQUEST_MINUTES * 60 * 1000),
      id: generateId(),
      redirectUri,
      // There is one scope; anything else asked for (offline_access) is simply not granted.
      scope: OAUTH_SCOPE,
      state
    }
  });
  return `${origin}/oauth/consent/${request.id}`;
}

export type PendingAuthorization = {
  id: string;
  appName: string;
  /** Host the app's metadata document is published on, when it has one. */
  publisher: string | null;
  returnTo: string;
  /** Only an app on this computer can receive the answer (Claude Code, VS Code). */
  returnsToThisComputer: boolean;
};

export async function getPendingAuthorization(id: string): Promise<PendingAuthorization | null> {
  const request = await prisma.oAuthRequest.findUnique({ include: { client: true }, where: { id } });
  if (!request || request.codeHash || request.expiresAt <= new Date()) return null;
  const returnTo = redirectLabel(request.redirectUri);
  return {
    appName: request.client.name,
    id: request.id,
    publisher: clientPublisher(request.client),
    returnTo,
    returnsToThisComputer: /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(returnTo)
  };
}

/** Step 2. Returns the address to send the browser back to, or null if the request is gone. */
export async function decideAuthorization(id: string, userId: string, approve: boolean, origin: string) {
  const issuer = endpoints(origin).issuer;
  const request = await prisma.oAuthRequest.findUnique({ where: { id } });
  if (!request || request.codeHash || request.expiresAt <= new Date()) return null;

  if (!approve) {
    await prisma.oAuthRequest.deleteMany({ where: { codeHash: null, id } });
    return errorRedirect(request.redirectUri, issuer, request.state, "access_denied", "The person declined.");
  }

  const code = generateToken("code");
  // Only an unanswered request can be approved, so a double click cannot make two codes.
  const { count } = await prisma.oAuthRequest.updateMany({
    data: { codeHash: hashToken(code), userId },
    where: { codeHash: null, expiresAt: { gt: new Date() }, id }
  });
  if (count === 0) return null;
  return withParams(request.redirectUri, { code, iss: issuer, state: request.state });
}

async function issueTokens(connectionId: string, connectionExpiresAt: Date, now: Date) {
  const access = generateToken("access");
  const refresh = generateToken("refresh");
  const refreshExpiresAt = new Date(Math.min(now.getTime() + REFRESH_TOKEN_DAYS * DAY_MS, connectionExpiresAt.getTime()));
  await prisma.oAuthToken.createMany({
    data: [
      {
        connectionId,
        expiresAt: new Date(now.getTime() + ACCESS_TOKEN_SECONDS * 1000),
        kind: "ACCESS",
        tokenHash: hashToken(access)
      },
      { connectionId, expiresAt: refreshExpiresAt, kind: "REFRESH", tokenHash: hashToken(refresh) }
    ]
  });
  return {
    access_token: access,
    expires_in: ACCESS_TOKEN_SECONDS,
    refresh_token: refresh,
    scope: OAUTH_SCOPE,
    token_type: "Bearer"
  };
}

function checkResource(form: URLSearchParams, origin: string) {
  const resource = form.get("resource");
  if (resource && !sameResource(resource, endpoints(origin).resource)) {
    throw new OAuthError("invalid_target", `This server only issues tokens for ${endpoints(origin).resource}.`);
  }
}

/** Step 3, grant_type=authorization_code. */
export async function exchangeCode(form: URLSearchParams, client: OAuthClientRecord, origin: string) {
  checkResource(form, origin);
  const code = form.get("code") ?? "";
  const request = code ? await prisma.oAuthRequest.findUnique({ where: { codeHash: hashToken(code) } }) : null;
  const now = new Date();
  if (!request || !request.userId || request.clientId !== client.id || request.expiresAt <= now) {
    throw new OAuthError("invalid_grant", "The code is wrong, expired or for another app.");
  }
  if (request.redirectUri !== form.get("redirect_uri")) {
    throw new OAuthError("invalid_grant", "redirect_uri does not match the one used to get the code.");
  }
  if (!verifyPkce(form.get("code_verifier") ?? "", request.codeChallenge)) {
    throw new OAuthError("invalid_grant", "The PKCE code_verifier does not match.");
  }
  // A code works once, even when two requests race.
  const { count } = await prisma.oAuthRequest.updateMany({
    data: { usedAt: now },
    where: { id: request.id, usedAt: null }
  });
  if (count === 0) throw new OAuthError("invalid_grant", "This code was already used.");

  const connection = await prisma.oAuthConnection.create({
    data: {
      clientId: client.id,
      createdAt: now,
      expiresAt: new Date(now.getTime() + CONNECTION_DAYS * DAY_MS),
      scope: request.scope,
      userId: request.userId
    }
  });
  return issueTokens(connection.id, connection.expiresAt, now);
}

/** Step 3 again later, grant_type=refresh_token: the old refresh token stops working. */
export async function refreshTokens(form: URLSearchParams, client: OAuthClientRecord, origin: string) {
  checkResource(form, origin);
  const presented = form.get("refresh_token") ?? "";
  const token = presented
    ? await prisma.oAuthToken.findUnique({ include: { connection: true }, where: { tokenHash: hashToken(presented) } })
    : null;
  const now = new Date();
  const invalid = () => new OAuthError("invalid_grant", "The refresh token is wrong, expired or revoked. Sign in again.");
  if (!token || token.kind !== "REFRESH" || token.connection.clientId !== client.id) throw invalid();
  const { connection } = token;
  if (connection.revokedAt || connection.expiresAt <= now || token.expiresAt <= now) throw invalid();

  if (token.usedAt) {
    // Used before. A quick retry (a lost response) is refused but leaves the
    // connection alone; a late reuse means someone copied it, so end the connection.
    if (now.getTime() - token.usedAt.getTime() > RETRY_GRACE_MS) {
      await prisma.oAuthConnection.updateMany({ data: { revokedAt: now }, where: { id: connection.id, revokedAt: null } });
    }
    throw invalid();
  }
  const { count } = await prisma.oAuthToken.updateMany({ data: { usedAt: now }, where: { id: token.id, usedAt: null } });
  if (count === 0) throw invalid();

  // Housekeeping: tokens of this connection that can no longer be used.
  await prisma.oAuthToken.deleteMany({
    where: { connectionId: connection.id, expiresAt: { lt: new Date(now.getTime() - DAY_MS) } }
  });
  return issueTokens(connection.id, connection.expiresAt, now);
}

/** RFC 7009. Revoking either token ends the whole connection. */
export async function revokeToken(form: URLSearchParams, client: OAuthClientRecord) {
  const presented = form.get("token") ?? "";
  if (!presented) return;
  const token = await prisma.oAuthToken.findUnique({ include: { connection: true }, where: { tokenHash: hashToken(presented) } });
  if (!token || token.connection.clientId !== client.id) return;
  await prisma.oAuthConnection.updateMany({ data: { revokedAt: new Date() }, where: { id: token.connectionId, revokedAt: null } });
}

/** Checked on every MCP request and never cached, so revoking takes effect at once. */
export async function findActiveAccessToken(token: string) {
  const now = new Date();
  const found = await prisma.oAuthToken.findUnique({
    select: {
      connection: { select: { expiresAt: true, id: true, lastUsedAt: true, revokedAt: true } },
      expiresAt: true,
      kind: true
    },
    where: { tokenHash: hashToken(token) }
  });
  if (!found || found.kind !== "ACCESS" || found.expiresAt <= now) return null;
  const { connection } = found;
  if (connection.revokedAt || connection.expiresAt <= now) return null;
  return { id: connection.id, lastUsedAt: connection.lastUsedAt };
}

export async function recordConnectionUse(connection: { id: string; lastUsedAt: Date | null }) {
  const now = new Date();
  if (connection.lastUsedAt && now.getTime() - connection.lastUsedAt.getTime() < LAST_USED_STEP_MS) return;
  await prisma.oAuthConnection.updateMany({ data: { lastUsedAt: now }, where: { id: connection.id } });
}

export async function listConnections(userId: string): Promise<OAuthConnectionSummary[]> {
  const connections = await prisma.oAuthConnection.findMany({
    include: { client: true },
    orderBy: { createdAt: "desc" },
    where: { expiresAt: { gt: new Date() }, revokedAt: null, userId }
  });
  return connections.map((connection) => ({
    appHost: clientPublisher(connection.client) ?? redirectLabel(connection.client.redirectUris[0] ?? ""),
    appName: connection.client.name,
    createdAt: connection.createdAt.toISOString(),
    expiresAt: connection.expiresAt.toISOString(),
    id: connection.id,
    lastUsedAt: connection.lastUsedAt?.toISOString() ?? null
  }));
}

export async function revokeConnection(userId: string, id: string) {
  // The user id in the filter stops anyone ending someone else's connection.
  await prisma.oAuthConnection.updateMany({ data: { revokedAt: new Date() }, where: { id, revokedAt: null, userId } });
}
