import { corsJson, oauthOrigin, preflight, protectedResourceMetadata } from "@/server/oauth/endpoints";

// RFC 9728. MCP clients look here first to learn who signs people in.
export function GET(request: Request) {
  return corsJson(protectedResourceMetadata(oauthOrigin(request.url)));
}

export const OPTIONS = preflight;
