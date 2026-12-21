import type { Metadata } from "next";
import Link from "next/link";
import { SessionHint } from "@/components/session-provider";
import { ConsentButtons } from "@/features/mcp/consent-buttons";
import { requireUser } from "@/server/auth/require-user";
import { getPendingAuthorization } from "@/server/oauth/flow";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Connect an app",
  robots: { index: false, follow: false }
};

type ConsentPageProps = { params: Promise<{ id: string }> };

export default async function ConsentPage({ params }: ConsentPageProps) {
  const { id } = await params;
  const user = await requireUser(`/oauth/consent/${encodeURIComponent(id)}`);
  const request = await getPendingAuthorization(id);

  if (!request) {
    return (
      <main className="app-container page-hero max-w-2xl">
        <SessionHint signedIn />
        <p className="eyebrow">Connect an app</p>
        <h1 className="h2 mt-6">This sign-in link has expired.</h1>
        <p className="lead mt-6">Links last ten minutes and work once. Go back to your app and connect again.</p>
        <Link className="link-underline mt-6" href="/mcp">
          How connecting works
        </Link>
      </main>
    );
  }

  return (
    <main className="app-container page-hero max-w-2xl">
      <SessionHint signedIn />
      <p className="eyebrow">Connect an app</p>
      <h1 className="h2 mt-6 [overflow-wrap:anywhere]">Let {request.appName} use SeekSmart?</h1>
      <dl className="mt-8 grid gap-4 border-y border-ink/10 py-6 text-ink/80">
        {request.publisher ? (
          <div>
            <dt className="field-label">Published by</dt>
            <dd className="mt-1 font-mono [overflow-wrap:anywhere]">{request.publisher}</dd>
          </div>
        ) : null}
        <div>
          <dt className="field-label">Sends you back to</dt>
          <dd className="mt-1 font-mono [overflow-wrap:anywhere]">{request.returnTo}</dd>
        </div>
        <div>
          <dt className="field-label">Signed in as</dt>
          <dd className="mt-1 [overflow-wrap:anywhere]">{user.email ?? user.name ?? "Your account"}</dd>
        </div>
      </dl>
      {request.returnsToThisComputer ? (
        <p className="mt-6 text-ink/70">
          This app runs on your computer, such as Claude Code or VS Code. Allow it only if you just started connecting it.
        </p>
      ) : null}
      <div className="mt-6 grid gap-2 text-ink/70">
        <p>It will be able to search and read the SeekSmart catalogue for you.</p>
        <p>It cannot see your account, your likes or your audits, and cannot change anything.</p>
        <p>The connection lasts up to six months. You can end it any time from your dashboard.</p>
      </div>
      <ConsentButtons id={request.id} />
    </main>
  );
}
