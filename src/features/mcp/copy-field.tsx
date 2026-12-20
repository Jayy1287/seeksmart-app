"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

type CopyFieldProps = {
  /** Read out with the button, for example "address". */
  label: string;
  tone?: "light" | "night";
  value: string;
};

export function CopyField({ label, tone = "light", value }: CopyFieldProps) {
  const [copied, setCopied] = useState(false);
  const night = tone === "night";

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(`Copy this ${label}`, value);
    }
  }

  return (
    <div
      className={`flex w-full items-center gap-3 rounded-2xl border p-2 pl-4 ${
        night ? "border-white/15 bg-white/5 text-white" : "border-ink/10 bg-surface text-ink"
      }`}
    >
      <pre className="min-w-0 flex-1 whitespace-pre-wrap py-2.5 font-mono text-[0.78rem] leading-relaxed [overflow-wrap:anywhere] md:text-[0.9rem]">
        {value}
      </pre>
      <button
        aria-label={`Copy ${label}`}
        className={`btn btn-sm shrink-0 ${night ? "btn-light" : "btn-primary"}`}
        onClick={copy}
        type="button"
      >
        {copied ? <Check aria-hidden="true" size={15} /> : <Copy aria-hidden="true" size={15} />}
        <span aria-live="polite" className="sr-only sm:not-sr-only">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
