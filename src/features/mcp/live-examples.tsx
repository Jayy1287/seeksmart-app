"use client";

import { useState } from "react";
import Link from "next/link";
import { ScoreDial } from "@/components/ui/score-dial";

export type LiveExample = {
  job: string;
  question: string;
  tools: Array<{ fitScore: number | null; name: string; price: string; slug: string; why: string | null }>;
};

export function LiveExamples({ examples }: { examples: LiveExample[] }) {
  const [selected, setSelected] = useState(0);
  const example = examples[selected];

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
      <div aria-label="Example questions" className="grid content-start border-t border-white/10" role="group">
        {examples.map(({ question }, index) => (
          <button
            aria-pressed={index === selected}
            className={`flex items-start gap-4 border-b border-white/10 py-5 text-left text-lg leading-snug transition-colors duration-300 ${
              index === selected ? "text-white" : "text-white/50 hover:text-white/80"
            }`}
            key={question}
            onClick={() => setSelected(index)}
            type="button"
          >
            <span
              aria-hidden="true"
              className={`mt-2 h-2 w-2 shrink-0 rounded-full transition-colors duration-300 ${
                index === selected ? "bg-signal" : "bg-white/20"
              }`}
            />
            {question}
          </button>
        ))}
      </div>

      <div aria-live="polite">
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-white/50">SeekSmart answers</p>
        <p className="h3 mt-3 text-white">{example.job}</p>
        <ul className="mt-6 grid gap-px overflow-hidden rounded-3xl bg-white/10">
          {example.tools.map((tool) => (
            <li key={tool.slug}>
              <Link
                className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-5 bg-night p-5 transition-colors duration-300 hover:bg-night-2 md:p-6"
                href={`/tools/${tool.slug}`}
              >
                <span>
                  <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-lg font-medium text-white">{tool.name}</span>
                    <span className="font-mono text-xs text-white/50">{tool.price}</span>
                  </span>
                  {tool.why ? <span className="mt-1.5 block text-sm leading-relaxed text-white/60">{tool.why}</span> : null}
                </span>
                {tool.fitScore !== null ? (
                  <ScoreDial label={`${tool.name} fit`} size={48} tone="light" value={tool.fitScore} />
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
