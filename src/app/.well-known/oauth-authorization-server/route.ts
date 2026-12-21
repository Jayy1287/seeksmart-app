import { authorizationServerMetadata, corsJson, oauthOrigin, preflight } from "@/server/oauth/endpoints";

// RFC 8414. What SeekSmart's sign-in supports and where its endpoints are.
export function GET(request: Request) {
  return corsJson(authorizationServerMetadata(oauthOrigin(request.url)));
}

export const OPTIONS = preflight;
