"use client";

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { pad } from "@/features/content/slug";
import { claudeCodeCommand, MCP_CONFIG, MCP_URL } from "@/shared/mcp";
import { CopyField } from "./copy-field";

type Client = {
  copy: { label: string; value: string };
  link?: { href: string; label: string };
  name: string;
  note?: string;
  steps: string[];
};

// Steps follow each vendor's own help page, checked on 20 December 2026. ChatGPT is
// missing on purpose: it accepts OAuth or no sign-in, but not a key.
const clients: Client[] = [
  {
    name: "Claude",
    copy: { label: "address", value: MCP_URL },
    link: { href: "https://claude.ai/customize/connectors", label: "Open Claude connectors" },
    steps: [
      "Open Connectors, then choose Add and Add custom connector.",
      "Paste the address and continue.",
      "Set Sign-in method to API key and Send as to Authorization: Bearer.",
      "Paste your key, then Add.",
      "In a chat, press +, open Connectors and switch SeekSmart on."
    ],
    note: "Works on free plans too. On Team and Enterprise, an owner adds it and everyone shares that key."
  },
  {
    name: "Claude Code",
    copy: { label: "command", value: claudeCodeCommand() },
    steps: [
      "Replace YOUR_KEY with your key and run the command in a terminal.",
      "Start Claude Code and type /mcp to see it listed.",
      "Ask your question."
    ]
  },
  {
    name: "VS Code",
    copy: { label: "settings", value: MCP_CONFIG },
    steps: [
      "Open the file .copilot/mcp-config.json in your home folder, or create it.",
      "Paste these settings and replace YOUR_KEY with your key.",
      "Ask in Copilot Chat."
    ],
    note: "Keep the key out of files you share or commit."
  },
  {
    name: "Other apps",
    copy: { label: "settings", value: MCP_CONFIG },
    steps: [
      "Find the MCP settings in your app.",
      "Paste these settings and replace YOUR_KEY with your key.",
      "If it asks for a header, use Authorization with Bearer and your key."
    ],
    note: "The app must support remote servers with a key. ChatGPT does not yet."
  }
];

export function SetupGuide() {
  const [selected, setSelected] = useState(0);
  const client = clients[selected];

  return (
    <div>
      <div aria-label="Your app" className="flex flex-wrap gap-2" role="group">
        {clients.map(({ name }, index) => (
          <button
            aria-pressed={index === selected}
            className="chip"
            data-active={index === selected ? "true" : undefined}
            key={name}
            onClick={() => setSelected(index)}
            type="button"
          >
            {name}
          </button>
        ))}
      </div>

      <div className="mt-8">
        {/* A new key resets the "Copied" state when the app changes. */}
        <CopyField key={client.name} label={client.copy.label} value={client.copy.value} />
        <ol className="row-list mt-8">
          {client.steps.map((step, index) => (
            <li className="row-item grid-cols-[2.5rem_minmax(0,1fr)] items-baseline py-5" key={step}>
              <span className="font-mono text-sm text-signal tabular">{pad(index)}</span>
              <span className="text-lg leading-snug">{step}</span>
            </li>
          ))}
        </ol>
        <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          {client.note ? <p className="text-sm text-ink/60">{client.note}</p> : <span />}
          {client.link ? (
            <a className="link-underline shrink-0" href={client.link.href} rel="noreferrer" target="_blank">
              {client.link.label}
              <ArrowUpRight aria-hidden="true" size={15} />
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
