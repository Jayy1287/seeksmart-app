import { createPublicKey, verify, type JsonWebKey } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { generateId, generateToken, hashToken, isAllowedRedirectUri, sameHash } from "./format";
import { fetchPublicJson, UnsafeUrlError } from "./safe-fetch";

// The apps that sign people in. Two ways to be known:
// - Client ID Metadata Document (preferred by the MCP spec): the client id is an
//   https URL, and the document there lists the app's name and return addresses.
//   Claude Code and ChatGPT use this. Fetched on first use, kept for a day.
// - Dynamic registration (RFC 7591, kept for older clients): the app posts the
//   same details to /oauth/register and gets a random id back.

export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400
  ) {
    super(description);
  }
}

export type OAuthClientRecord = {
  id: string;
  name: string;
  redirectUris: string[];
  authMethod: string;
  secretHash: string | null;
  jwksUri: string | null;
};

const DOCUMENT_TTL_MS = 24 * 60 * 60 * 1000;
const AUTH_METHODS = ["none", "client_secret_basic", "client_secret_post", "private_key_jwt"] as const;

export function isMetadataDocumentClientId(clientId: string) {
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" && url.pathname !== "/" && !url.hash && clientId.length <= 300;
  } catch {
    return false;
  }
}

const clientName = z.string().trim().min(1).max(100);
const redirectUris = z
  .array(z.string().refine(isAllowedRedirectUri, "Return addresses must be https, http on localhost, or an app scheme."))
  .min(1)
  .max(10);

const metadataDocument = z.object({
  client_id: z.string(),
  client_name: clientName,
  jwks_uri: z.string().url().optional(),
  redirect_uris: redirectUris,
  token_endpoint_auth_method: z.enum(AUTH_METHODS).optional()
});

const registration = z.object({
  client_name: clientName.optional(),
  grant_types: z.array(z.string()).optional(),
  redirect_uris: redirectUris,
  response_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.enum(AUTH_METHODS).optional()
});

/** RFC 7591. Returns the registration response. */
export async function registerClient(body: unknown) {
  const parsed = registration.safeParse(body);
  if (!parsed.success) {
    throw new OAuthError("invalid_client_metadata", parsed.error.issues[0]?.message ?? "Invalid registration.");
  }
  const input = parsed.data;
  // RFC 7591's default when an app does not say is client_secret_basic.
  const authMethod = input.token_endpoint_auth_method ?? "client_secret_basic";
  if (authMethod === "private_key_jwt") {
    throw new OAuthError("invalid_client_metadata", "Use a client ID metadata document for private_key_jwt.");
  }
  if (input.grant_types?.some((grant) => grant !== "authorization_code" && grant !== "refresh_token")) {
    throw new OAuthError("invalid_client_metadata", "Only authorization_code and refresh_token are supported.");
  }
  if (input.response_types?.some((type) => type !== "code")) {
    throw new OAuthError("invalid_client_metadata", "Only the code response type is supported.");
  }

  const secret = authMethod === "none" ? null : generateToken("secret");
  const client = await prisma.oAuthClient.create({
    data: {
      authMethod,
      id: generateId(),
      name: input.client_name ?? "An unnamed app",
      redirectUris: input.redirect_uris,
      secretHash: secret ? hashToken(secret) : null
    }
  });

  return {
    client_id: client.id,
    client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    client_name: client.name,
    grant_types: ["authorization_code", "refresh_token"],
    redirect_uris: client.redirectUris,
    response_types: ["code"],
    token_endpoint_auth_method: authMethod,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {})
  };
}

/** Finds an app by id, fetching its metadata document when the id is a URL. */
export async function getClient(clientId: string): Promise<OAuthClientRecord | null> {
  if (!clientId || clientId.length > 300) return null;
  const stored = await prisma.oAuthClient.findUnique({ where: { id: clientId } });
  if (!isMetadataDocumentClientId(clientId)) return stored;
  if (stored?.fetchedAt && Date.now() - stored.fetchedAt.getTime() < DOCUMENT_TTL_MS) return stored;

  let document: z.infer<typeof metadataDocument>;
  try {
    const parsed = metadataDocument.safeParse(await fetchPublicJson(clientId));
    if (!parsed.success) throw new UnsafeUrlError(parsed.error.issues[0]?.message ?? "Invalid document.");
    document = parsed.data;
  } catch (error) {
    // A document that cannot be read now may have worked before: keep using the copy.
    if (stored) return stored;
    console.warn("Client metadata document rejected.", clientId, error instanceof Error ? error.message : error);
    return null;
  }
  if (document.client_id !== clientId) return null;
  const authMethod = document.token_endpoint_auth_method ?? "none";
  if (authMethod === "client_secret_basic" || authMethod === "client_secret_post") return null;
  if (authMethod === "private_key_jwt" && !document.jwks_uri) return null;

  const data = {
    authMethod,
    fetchedAt: new Date(),
    jwksUri: document.jwks_uri ?? null,
    name: document.client_name,
    redirectUris: document.redirect_uris,
    secretHash: null
  };
  return prisma.oAuthClient.upsert({ create: { id: clientId, ...data }, update: data, where: { id: clientId } });
}

/** The host a metadata-document app is published on, which the consent page names. */
export function clientPublisher(client: OAuthClientRecord) {
  return isMetadataDocumentClientId(client.id) ? new URL(client.id).host : null;
}

type ClientCredentials = {
  assertion?: string;
  clientId?: string;
  secret?: string;
};

const JWT_BEARER = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

/** Reads whichever way the app identified itself at the token endpoint. */
export function readClientCredentials(form: URLSearchParams, authorization: string | null): ClientCredentials {
  const basic = /^Basic +(\S+)$/i.exec(authorization ?? "")?.[1];
  if (basic) {
    const decoded = Buffer.from(basic, "base64").toString("utf8");
    const split = decoded.indexOf(":");
    if (split > 0) {
      try {
        return {
          clientId: decodeURIComponent(decoded.slice(0, split)),
          secret: decodeURIComponent(decoded.slice(split + 1))
        };
      } catch {
        // A stray "%" is a malformed credential, not a server error.
        throw new OAuthError("invalid_client", "The client credentials are malformed.", 401);
      }
    }
  }
  const assertion = form.get("client_assertion") ?? undefined;
  if (assertion && form.get("client_assertion_type") === JWT_BEARER) {
    return { assertion, clientId: form.get("client_id") ?? decodeJwt(assertion)?.payload.iss };
  }
  return { clientId: form.get("client_id") ?? undefined, secret: form.get("client_secret") ?? undefined };
}

/** Checks the app is who it says, by the method it registered with. */
export async function authenticateClient(credentials: ClientCredentials, audiences: string[]) {
  const client = credentials.clientId ? await getClient(credentials.clientId) : null;
  if (!client) throw new OAuthError("invalid_client", "Unknown client.", 401);

  switch (client.authMethod) {
    case "none":
      break;
    case "client_secret_basic":
    case "client_secret_post":
      if (!credentials.secret || !client.secretHash || !sameHash(hashToken(credentials.secret), client.secretHash)) {
        throw new OAuthError("invalid_client", "Client authentication failed.", 401);
      }
      break;
    case "private_key_jwt":
      if (!credentials.assertion || !client.jwksUri) {
        throw new OAuthError("invalid_client", "This client must sign a client assertion.", 401);
      }
      const jwksUri = client.jwksUri;
      await verifyClientAssertion(credentials.assertion, client.id, audiences, (refresh) => loadKeys(jwksUri, refresh));
      break;
    default:
      throw new OAuthError("invalid_client", "Client authentication failed.", 401);
  }
  return client;
}

type PublicJwk = JsonWebKey & { kid?: string };

type DecodedJwt = {
  header: { alg?: string; kid?: string };
  payload: { aud?: string | string[]; exp?: number; iss?: string; jti?: string; nbf?: number; sub?: string };
  signed: Buffer;
  signature: Buffer;
};

function decodeJwt(token: string): DecodedJwt | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    return {
      header: JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")),
      payload: JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")),
      signature: Buffer.from(parts[2], "base64url"),
      signed: Buffer.from(`${parts[0]}.${parts[1]}`)
    };
  } catch {
    return null;
  }
}

const keySets = new Map<string, { fetchedAt: number; keys: PublicJwk[] }>();
const usedAssertions = new Map<string, number>();

async function loadKeys(jwksUri: string, refresh: boolean) {
  const cached = keySets.get(jwksUri);
  if (cached && !refresh && Date.now() - cached.fetchedAt < 60 * 60 * 1000) return cached.keys;
  const body = (await fetchPublicJson(jwksUri)) as { keys?: unknown };
  const keys = Array.isArray(body?.keys) ? (body.keys as PublicJwk[]) : [];
  keySets.set(jwksUri, { fetchedAt: Date.now(), keys });
  return keys;
}

/**
 * RFC 7523 client assertion: signed by a key the app publishes, for us, recently,
 * once. `keys(true)` must fetch afresh, for apps that have just rotated keys.
 */
export async function verifyClientAssertion(
  assertion: string,
  clientId: string,
  audiences: string[],
  keys: (refresh: boolean) => Promise<PublicJwk[]>
) {
  const fail = (why: string): never => {
    throw new OAuthError("invalid_client", `Client assertion rejected: ${why}.`, 401);
  };
  const jwt = decodeJwt(assertion) ?? fail("not a JWT");
  const { alg, kid } = jwt.header;
  if (alg !== "RS256" && alg !== "ES256") fail("unsupported algorithm");

  const now = Math.floor(Date.now() / 1000);
  const { aud, exp, iss, jti, nbf, sub } = jwt.payload;
  if (iss !== clientId || sub !== clientId) fail("wrong issuer or subject");
  const audienceList = Array.isArray(aud) ? aud : [aud];
  if (!audienceList.some((value) => value && audiences.includes(value))) fail("wrong audience");
  if (typeof exp !== "number" || exp < now - 30 || exp > now + 600) fail("expired or too long-lived");
  if (typeof nbf === "number" && nbf > now + 30) fail("not valid yet");

  const matches = (set: PublicJwk[]) =>
    set.filter((key) => (kid ? key.kid === kid : true) && key.kty === (alg === "RS256" ? "RSA" : "EC"));
  let candidates = matches(await keys(false));
  if (candidates.length === 0) candidates = matches(await keys(true));

  const valid = candidates.some((jwk) => {
    try {
      const key = createPublicKey({ format: "jwk", key: jwk });
      return verify("sha256", jwt.signed, alg === "ES256" ? { dsaEncoding: "ieee-p1363", key } : key, jwt.signature);
    } catch {
      return false;
    }
  });
  if (!valid) fail("bad signature");

  // One use per assertion, per server instance. The 10-minute lifetime bounds the rest.
  if (jti) {
    for (const [id, expiry] of usedAssertions) if (expiry < now) usedAssertions.delete(id);
    const seen = `${clientId} ${jti}`;
    if (usedAssertions.has(seen)) fail("already used");
    usedAssertions.set(seen, exp as number);
  }
}
