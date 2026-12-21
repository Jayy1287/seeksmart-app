import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";

/** Points people who already use an assistant to the MCP server. */
export function McpCallout() {
  return (
    <Reveal className="grid gap-8 border-y border-ink/10 py-10 md:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end lg:gap-16">
      <div>
        <p className="eyebrow">MCP server</p>
        <h2 className="h2 mt-5">
          Already use Claude or ChatGPT? <span className="ghost-word">Ask it there.</span>
        </h2>
      </div>
      <div>
        <p className="text-lg text-ink/60">
          Connect SeekSmart and your assistant can search this catalogue. Free with an account.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link className="btn btn-primary" href="/mcp">
            See how it works
            <ArrowRight aria-hidden="true" size={16} />
          </Link>
          <Link className="btn btn-ghost" href="/mcp#setup">
            Connect your assistant
          </Link>
        </div>
      </div>
    </Reveal>
  );
}
