import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { SplitReveal } from "@/components/motion/split-reveal";
import { SessionHint } from "@/components/session-provider";
import { ConnectedApps } from "@/features/mcp/connected-apps";
import { KeyManager } from "@/features/mcp/key-manager";
import { requireUser } from "@/server/auth/require-user";
import { listMcpKeys } from "@/server/mcp/keys";
import { listConnections } from "@/server/oauth/flow";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "MCP keys and apps",
  description: "Create and revoke your SeekSmart MCP keys.",
  robots: { index: false, follow: false }
};

export default async function McpKeysPage() {
  const user = await requireUser("/dashboard/keys");
  const [keys, connections] = await Promise.all([listMcpKeys(user.id), listConnections(user.id)]);

  return (
    <main>
      <SessionHint signedIn />
      <section className="app-container page-hero">
        <Reveal>
          <Link className="link-underline text-sm" href="/dashboard">
            <ArrowLeft aria-hidden="true" size={15} />
            Dashboard
          </Link>
        </Reveal>
        <Reveal>
          <p className="eyebrow mt-8">MCP access</p>
        </Reveal>
        <SplitReveal
          className="h1 mt-6"
          lines={[["Your keys"], [{ text: "and connected apps.", className: "ghost-word" }]]}
        />
        <Reveal delay={0.3}>
          <p className="lead mt-6">Most apps connect by signing in. For the rest, make one key per app, so you can stop one without the others.</p>
          <Link className="link-underline mt-5" href="/mcp#setup">
            How to connect your app
            <ArrowUpRight aria-hidden="true" size={15} />
          </Link>
        </Reveal>
      </section>
      <section className="app-container pb-24 md:pb-32">
        <KeyManager initialKeys={keys} today={new Date().toISOString()} />
        <ConnectedApps initialConnections={connections} />
      </section>
    </main>
  );
}
