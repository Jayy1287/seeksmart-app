import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { SplitReveal } from "@/components/motion/split-reveal";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { DiscoverForm } from "@/features/discover/discover-form";
import { DiscoveredJob } from "@/features/discover/discovered-job";
import { McpCallout } from "@/features/mcp/mcp-callout";
import { discover } from "@/server/catalogue/discover";
import { getCatalogue } from "@/server/catalogue/snapshot";
import { AUDIENCES, REGIONS } from "@/shared/catalogue";

export const metadata: Metadata = {
  title: "Find where AI can help",
  description:
    "Describe a problem in your own words and see which specialised AI tools can do what a general assistant cannot, by industry and region.",
  alternates: { canonical: "/discover" }
};

const examples: Array<{ industry?: string; problem: string }> = [
  { problem: "We miss calls while we are out on a job" },
  { problem: "My cows get sick and I notice too late" },
  { problem: "Counting materials from drawings takes days" },
  { problem: "I can't hear people on the phone" },
  { problem: "My insurer refused to pay for treatment" }
];

type DiscoverPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function DiscoverPage({ searchParams }: DiscoverPageProps) {
  const params = await searchParams;
  const read = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 500) || undefined;
  };
  const catalogue = await getCatalogue();
  const problem = read("problem");
  // Unknown filter values are dropped, so an old link still gives results.
  const industry = catalogue.industries.find(({ slug }) => slug === read("industry"));
  const region = Object.keys(REGIONS).find((slug) => slug === read("region"));
  const audience = Object.keys(AUDIENCES).find((slug) => slug === read("audience"));
  const freeOnly = read("free") === "1";

  const asked = Boolean(problem || industry);
  const jobs = asked
    ? discover(catalogue, {
        audience,
        freeOnly,
        industry: industry?.slug,
        problem,
        region,
        toolLimit: 3,
        useCaseLimit: 3
      })
    : [];

  return (
    <main>
      <section className="app-container page-hero">
        <Reveal>
          <p className="eyebrow">Discover</p>
        </Reveal>
        <SplitReveal
          className="h1 mt-6 max-w-4xl"
          lines={[["What takes too long?"], [{ text: "Say it in your words.", className: "ghost-word" }]]}
        />
        <Reveal delay={0.3}>
          <DiscoverForm
            industries={catalogue.industries}
            // A new search must reset the uncontrolled fields.
            key={JSON.stringify([problem, industry?.slug, region, audience, freeOnly])}
            values={{ audience, free: freeOnly, industry: industry?.slug, problem, region }}
          />
        </Reveal>
        {!asked ? (
          <Stagger className="mt-8 flex flex-wrap gap-2" delay={0.4}>
            {examples.map((example) => (
              <StaggerItem key={example.problem}>
                <Link className="chip" href={{ pathname: "/discover", query: example }}>
                  {example.problem}
                </Link>
              </StaggerItem>
            ))}
          </Stagger>
        ) : null}
      </section>

      {jobs.length > 0 ? (
        <section aria-label="Results" className="app-container grid gap-20 pb-24 md:gap-28 md:pb-32">
          {jobs.map((job, index) => (
            <DiscoveredJob index={index} job={job} key={job.useCase.slug} />
          ))}
        </section>
      ) : null}

      {asked && jobs.length === 0 ? (
        <section className="app-container pb-24 md:pb-32">
          <div className="border-y border-ink/10 py-12">
            <h2 className="h3">Nothing here does that yet.</h2>
            <p className="mt-3 max-w-xl text-ink/60">
              Name the task and the things involved, or remove a filter. If it is mostly writing,
              summarising or explaining, a general assistant such as ChatGPT or Claude may be enough.
            </p>
            <Link className="link-underline mt-6" href="/use-cases">
              Browse every use case
              <ArrowUpRight aria-hidden="true" size={15} />
            </Link>
          </div>
        </section>
      ) : null}

      {asked ? (
        <section className="app-container pb-24 md:pb-32">
          <Link
            className="row-item group grid-cols-[minmax(0,1fr)_auto] border-t border-ink/10 py-7"
            href="/audit/questions"
          >
            <span>
              <span className="h3 block">Not sure which comes first?</span>
              <span className="mt-1 block text-ink/55">The audit ranks them for your business and plans a pilot.</span>
            </span>
            <span className="row-arrow">
              <ArrowRight aria-hidden="true" size={16} />
            </span>
          </Link>
        </section>
      ) : null}

      <section className="app-container pb-24 md:pb-32">
        <McpCallout />
      </section>
    </main>
  );
}
