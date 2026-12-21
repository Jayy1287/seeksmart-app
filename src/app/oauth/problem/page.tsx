import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Could not connect",
  robots: { index: false, follow: false }
};

// Fixed messages only: the reason in the address picks one, so nobody can put
// their own words on a SeekSmart page.
const REASONS: Record<string, string> = {
  "unknown-app": "SeekSmart does not know this app, or could not read its details.",
  "wrong-return-address": "The app asked to send you back to an address it never registered, so we stopped."
};

type ProblemPageProps = { searchParams: Promise<{ reason?: string | string[] }> };

export default async function ProblemPage({ searchParams }: ProblemPageProps) {
  const { reason } = await searchParams;
  const message = REASONS[Array.isArray(reason) ? reason[0] : (reason ?? "")] ?? "Something about this sign-in link is wrong.";

  return (
    <main className="app-container page-hero max-w-2xl">
      <p className="eyebrow">Connect an app</p>
      <h1 className="h2 mt-6">We could not connect this app.</h1>
      <p className="lead mt-6">{message}</p>
      <p className="mt-4 text-ink/70">
        Remove SeekSmart from the app and add it again. If it keeps happening, the app may not support SeekSmart yet;
        a personal key works in most apps.
      </p>
      <Link className="link-underline mt-6" href="/mcp#setup">
        Other ways to connect
      </Link>
    </main>
  );
}
