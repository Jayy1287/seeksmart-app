import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { ScoreDial } from "@/components/ui/score-dial";
import { formatPricing } from "@/features/tools/tool-row";

type Job = {
  useCase: { implementationSteps: string[]; name: string; outcome: string | null; slug: string };
  tools: Array<{
    fit: { fitScore: number | null; limitations: string | null };
    madeForIndustry: boolean;
    tool: {
      assistantInstead: string | null;
      edgeWhy: string | null;
      hasFreePlan: boolean;
      name: string;
      pricingType: string;
      shortDescription: string;
      slug: string;
      startingPrice: number | null;
    };
  }>;
};

export function DiscoveredJob({ index, job }: { index: number; job: Job }) {
  const { tools, useCase } = job;
  const firstStep = useCase.implementationSteps[0];
  // One line per job is enough; the tool pages carry their own.
  const assistantInstead = tools.find(({ tool }) => tool.assistantInstead)?.tool.assistantInstead;

  return (
    <article>
      <Reveal className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <p className="eyebrow">{index === 0 ? "Closest match" : "Also worth a look"}</p>
          <h2 className="h2 mt-5">{useCase.name}</h2>
          {useCase.outcome ? <p className="mt-4 text-lg text-ink/60">{useCase.outcome}</p> : null}
        </div>
        <Link className="link-underline shrink-0" href={`/use-cases/${useCase.slug}`}>
          Steps and all tools
          <ArrowUpRight aria-hidden="true" size={15} />
        </Link>
      </Reveal>

      <Stagger as="ul" className="row-list mt-10" inView>
        {tools.map(({ fit, madeForIndustry, tool }) => (
          <StaggerItem as="li" key={tool.slug}>
            <Link
              className="row-item group grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-3 py-6 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto] md:gap-x-10"
              href={`/tools/${tool.slug}`}
            >
              <div className="min-w-0">
                <h3 className="font-display text-[1.45rem] font-bold leading-tight tracking-[-0.03em]">{tool.name}</h3>
                <p className="mt-1.5 text-[0.95rem] leading-snug text-ink/60">{tool.shortDescription}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="tag">
                    {tool.startingPrice ? `From $${tool.startingPrice}/mo` : formatPricing(tool.pricingType)}
                  </span>
                  {tool.hasFreePlan ? <span className="tag">Free plan</span> : null}
                  {madeForIndustry ? <span className="tag tag-signal">Built for your industry</span> : null}
                </div>
              </div>
              <div className="col-span-2 grid content-start gap-3 text-[0.95rem] leading-relaxed md:col-span-1 md:col-start-2 md:row-start-1">
                {tool.edgeWhy ? <p className="text-ink/80">{tool.edgeWhy}</p> : null}
                {fit.limitations ? (
                  <p className="text-ink/55">
                    <span className="font-medium text-ink/75">Watch out: </span>
                    {fit.limitations}
                  </p>
                ) : null}
              </div>
              {fit.fitScore !== null ? (
                <ScoreDial
                  className="col-start-2 row-start-1 md:col-start-3"
                  label={`${tool.name} fit`}
                  size={52}
                  tone={index === 0 ? "signal" : "ink"}
                  value={fit.fitScore}
                />
              ) : null}
            </Link>
          </StaggerItem>
        ))}
      </Stagger>

      <dl className="mt-6 grid gap-5 text-[0.95rem] leading-relaxed md:grid-cols-2 md:gap-10">
        {firstStep ? <Note label="Start by">{firstStep}</Note> : null}
        {assistantInstead ? <Note label="When ChatGPT or Claude is enough">{assistantInstead}</Note> : null}
      </dl>
    </article>
  );
}

function Note({ children, label }: { children: string; label: string }) {
  return (
    <div>
      <dt className="font-mono text-[0.7rem] uppercase tracking-[0.14em] text-ink/45">{label}</dt>
      <dd className="mt-1.5 text-ink/75">{children}</dd>
    </div>
  );
}
