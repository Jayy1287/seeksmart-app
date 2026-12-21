import { authenticateClient, OAuthError, readClientCredentials } from "@/server/oauth/clients";
import { corsJson, endpoints, oauthOrigin, preflight } from "@/server/oauth/endpoints";
import { exchangeCode, refreshTokens } from "@/server/oauth/flow";
import { handleOAuth, limitByIp, readForm } from "@/server/oauth/request";

export const dynamic = "force-dynamic";

/** Swaps a code or a refresh token for tokens. */
export function POST(request: Request) {
  return handleOAuth(async () => {
    limitByIp(request, "token", 120, 60 * 1000);
    const origin = oauthOrigin(request.url);
    const urls = endpoints(origin);
    const form = await readForm(request);
    const client = await authenticateClient(
      readClientCredentials(form, request.headers.get("authorization")),
      [urls.token, urls.issuer, `${urls.issuer}/`]
    );
    const grant = form.get("grant_type");
    if (grant === "authorization_code") return corsJson(await exchangeCode(form, client, origin));
    if (grant === "refresh_token") return corsJson(await refreshTokens(form, client, origin));
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  });
}

export const OPTIONS = preflight;
