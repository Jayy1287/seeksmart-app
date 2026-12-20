import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { MCP_URL } from "@/shared/mcp";
import { CopyField } from "./copy-field";

/** Points people who already use an assistant to the MCP server. */
export function McpCallout() {
  return (
    <Reveal className="grid gap-8 border-y border-ink/10 py-10 md:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-16">
      <div>
        <p className="eyebrow">MCP server</p>
        <h2 className="h2 mt-5">
          Already use Claude? <span className="ghost-word">Ask it there.</span>
        </h2>
      </div>
      <div>
        <p className="text-lg text-ink/60">
          Add one address and your assistant can search this catalogue. Free, no account.
        </p>
        <div className="mt-5">
          <CopyField label="address" value={MCP_URL} />
        </div>
        <Link className="link-underline mt-5" href="/mcp">
          Set it up
          <ArrowUpRight aria-hidden="true" size={15} />
        </Link>
      </div>
    </Reveal>
  );
}
