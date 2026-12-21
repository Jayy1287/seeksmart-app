import { oauthOrigin } from "@/server/oauth/endpoints";
import { AuthorizePageError, startAuthorization } from "@/server/oauth/flow";
import { handleOAuth, limitByIp } from "@/server/oauth/request";

export const dynamic = "force-dynamic";

/**
 * Where an app sends people to sign in. Checks the app, then hands over to the
 * consent page. A doubtful app gets an explanation here, never a redirect.
 */
export function GET(request: Request) {
  return handleOAuth(async () => {
    limitByIp(request, "authorize", 60, 60 * 1000);
    const origin = oauthOrigin(request.url);
    try {
      return Response.redirect(await startAuthorization(new URL(request.url).searchParams, origin), 302);
    } catch (error) {
      if (!(error instanceof AuthorizePageError)) throw error;
      const problem = new URL(`${origin}/oauth/problem`);
      problem.searchParams.set("reason", error.reason);
      return Response.redirect(problem.toString(), 302);
    }
  });
}
