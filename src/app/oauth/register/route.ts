import { OAuthError, registerClient } from "@/server/oauth/clients";
import { corsJson, preflight } from "@/server/oauth/endpoints";
import { handleOAuth, limitByIp } from "@/server/oauth/request";

export const dynamic = "force-dynamic";

/** RFC 7591 dynamic registration, for apps that do not publish a metadata document. */
export function POST(request: Request) {
  return handleOAuth(async () => {
    limitByIp(request, "register", 20, 60 * 60 * 1000);
    const text = await request.text();
    if (text.length > 16 * 1024) throw new OAuthError("invalid_client_metadata", "The registration is too large.");
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new OAuthError("invalid_client_metadata", "The registration must be JSON.");
    }
    return corsJson(await registerClient(body), { status: 201 });
  });
}

export const OPTIONS = preflight;
