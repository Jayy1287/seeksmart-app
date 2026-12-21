import { authenticateClient, readClientCredentials } from "@/server/oauth/clients";
import { CORS_HEADERS, endpoints, oauthOrigin, preflight } from "@/server/oauth/endpoints";
import { revokeToken } from "@/server/oauth/flow";
import { handleOAuth, limitByIp, readForm } from "@/server/oauth/request";

export const dynamic = "force-dynamic";

/** RFC 7009. Answers 200 whether or not the token existed. */
export function POST(request: Request) {
  return handleOAuth(async () => {
    limitByIp(request, "revoke", 60, 60 * 1000);
    const urls = endpoints(oauthOrigin(request.url));
    const form = await readForm(request);
    const client = await authenticateClient(
      readClientCredentials(form, request.headers.get("authorization")),
      [urls.revocation, urls.token, urls.issuer, `${urls.issuer}/`]
    );
    await revokeToken(form, client);
    return new Response(null, { headers: CORS_HEADERS, status: 200 });
  });
}

export const OPTIONS = preflight;
