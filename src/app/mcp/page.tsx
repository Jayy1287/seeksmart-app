import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { Magnetic } from "@/components/motion/magnetic";
import { Reveal } from "@/components/motion/reveal";
import { SplitReveal } from "@/components/motion/split-reveal";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { ContentHero } from "@/features/content/content-hero";
import { pad } from "@/features/content/slug";
import { LiveExamples, type LiveExample } from "@/features/mcp/live-examples";
import { SetupGuide } from "@/features/mcp/setup-guide";
import { formatPricing } from "@/features/tools/tool-row";
import { discover } from "@/server/catalogue/discover";
import { getCatalogue } from "@/server/catalogue/snapshot";
import { MCP_TOOLS } from "@/shared/mcp";

export const revalidate = 21600;

const title = "Use SeekSmart in Claude";
const description =
  "Connect the free SeekSmart MCP server and let your AI assistant search, compare and recommend specialised AI tools.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/mcp" },
  openGraph: { title, description, url: "/mcp", type: "website" }
};

const questions = [
  "My cows get sick and I notice too late.",
  "We miss calls while we are out on a job.",
  "We keep running out of stock.",
  "Counting materials from drawings takes days."
];

const facts = [
  { title: "Free with an account", body: "Sign in from your app, or make a key. Disconnect any time." },
  { title: "It only reads", body: "It cannot change anything in your apps or files." },
  { title: "Your questions are not saved", body: "We only note when a key or app was last used. Your assistant keeps its own history." },
  { title: "Scores are our judgement", body: "They are not user ratings. Prices carry the date we checked them." }
];

export default async function McpPage() {
  const catalogue = await getCatalogue();
  // The same function the server runs, so the page never shows an invented answer.
  const examples = questions.flatMap((question): LiveExample[] => {
    const [best] = discover(catalogue, { problem: question, toolLimit: 3, useCaseLimit: 1 });
    if (!best) return [];
    return [
      {
        job: best.useCase.name,
        question,
        tools: best.tools.map(({ fit, tool }) => ({
          fitScore: fit.fitScore,
          name: tool.name,
          price: tool.startingPrice ? `From $${tool.startingPrice}/mo` : formatPricing(tool.pricingType),
          slug: tool.slug,
          why: tool.edgeWhy
        }))
      }
    ];
  });

  return (
    <main>
      <ContentHero
        eyebrow="MCP server"
        lead={`Give your AI assistant ${catalogue.tools.length.toLocaleString("en")} researched tools to recommend from.`}
        lines={[["Ask Claude."], [{ text: "It asks SeekSmart.", className: "ghost-word" }]]}
      >
        <div className="flex flex-wrap gap-3">
          <Magnetic>
            <a className="btn btn-primary btn-lg" href="#setup">
              How to connect
              <ArrowDown aria-hidden="true" size={18} />
            </a>
          </Magnetic>
          <Link className="btn btn-ghost btn-lg" href="/dashboard/keys">
            Your keys and apps
            <ArrowRight aria-hidden="true" size={18} />
          </Link>
        </div>
        <p className="mt-5 flex items-center gap-2 text-sm text-ink/60">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          Free with a SeekSmart account.
        </p>
      </ContentHero>

      {examples.length > 0 ? (
        <section className="app-container pb-16 md:pb-24">
          <div
            className="night spotlight spotlight-strong rounded-[2rem] px-5 py-12 sm:px-10 md:rounded-[2.5rem] md:px-16 md:py-20"
            data-spotlight
          >
            <div className="relative">
              <p className="eyebrow">Real answers</p>
              <SplitReveal
                as="h2"
                className="h2 mb-10 mt-5 text-white md:mb-14"
                inView
                lines={[["Just say"], [{ text: "what is wrong.", className: "text-signal" }]]}
              />
              <LiveExamples examples={examples} />
            </div>
          </div>
        </section>
      ) : null}

      <section className="app-container section-tight scroll-mt-24" id="setup">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-20">
          <div>
            <Reveal>
              <p className="eyebrow">Set up</p>
            </Reveal>
            <SplitReveal
              as="h2"
              className="h2 mt-5"
              inView
              lines={[["Paste. Sign in."], [{ text: "A minute's work.", className: "ghost-word" }]]}
            />
            <Reveal delay={0.15}>
              <p className="mt-8 max-w-sm text-ink/70">
                Claude, ChatGPT and most apps sign you in to SeekSmart. For the rest, use a personal key.
              </p>
              <Link className="link-underline mt-4" href="/dashboard/keys">
                Get a key
                <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </Reveal>
          </div>
          <Reveal>
            <SetupGuide />
          </Reveal>
        </div>
      </section>

      <section className="app-container section-tight">
        <SplitReveal
          as="h2"
          className="h2"
          inView
          lines={[["What it"], [{ text: "can do.", className: "ghost-word" }]]}
        />
        <Stagger as="ol" className="row-list mt-12" inView>
          {MCP_TOOLS.map((tool, index) => (
            <StaggerItem
              as="li"
              className="row-item grid-cols-[2.5rem_minmax(0,1fr)] items-baseline gap-y-2 py-6 md:grid-cols-[3.5rem_minmax(0,1fr)_minmax(0,1.2fr)_16rem] md:gap-x-8"
              key={tool.name}
            >
              <span className="font-mono text-sm text-ink/50 tabular">{pad(index)}</span>
              <span className="font-display text-[1.35rem] font-bold leading-[1.1] tracking-[-0.03em] md:text-[1.6rem]">
                {tool.title}
              </span>
              <span className="col-start-2 text-ink/60 md:col-start-3">{tool.body}</span>
              <code className="col-start-2 font-mono text-xs text-ink/50 md:col-start-4 md:text-right">{tool.name}</code>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      <section aria-label="Good to know" className="app-container pb-24 pt-10 md:pb-32">
        <Stagger as="ul" className="grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-4" inView>
          {facts.map((fact) => (
            <StaggerItem as="li" className="border-t border-ink/15 pt-5" key={fact.title}>
              <p className="font-medium">{fact.title}</p>
              <p className="mt-2 text-sm leading-relaxed text-ink/60">{fact.body}</p>
            </StaggerItem>
          ))}
        </Stagger>
      </section>
    </main>
  );
}
