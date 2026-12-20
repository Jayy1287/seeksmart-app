"use client";

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { pad } from "@/features/content/slug";
import { MCP_CONFIG, MCP_URL } from "@/shared/mcp";
import { CopyField } from "./copy-field";

type Client = {
  copy: { label: string; value: string };
  link?: { href: string; label: string };
  name: string;
  note?: string;
  steps: string[];
};

// Steps follow each vendor's own help page, checked on 20 December 2026.
const clients: Client[] = [
  {
    name: "Claude",
    copy: { label: "address", value: MCP_URL },
    link: { href: "https://claude.ai/customize/connectors", label: "Open Claude connectors" },
    steps: [
      "Open Connectors, then choose Add and Add custom connector.",
      "Paste the address and continue.",
      "Pick No sign-in, then Add.",
      "In a chat, press +, open Connectors and switch SeekSmart on."
    ],
    note: "Works on free plans too. On Team and Enterprise, an owner adds it first."
  },
  {
    name: "Claude Code",
    copy: {
      label: "command",
      value: `claude mcp add --transport http --scope user seeksmart ${MCP_URL}`
    },
    steps: ["Run the command in a terminal.", "Start Claude Code and type /mcp to see it listed.", "Ask your question."]
  },
  {
    name: "ChatGPT",
    copy: { label: "address", value: MCP_URL },
    link: { href: "https://chatgpt.com/plugins", label: "Open ChatGPT plugins" },
    steps: [
      "Press + and choose Add custom MCP server.",
      "Name it SeekSmart and paste the address as the Server URL.",
      "Choose No authentication, accept the notice and create it.",
      "Install it, then type @ in a chat and pick SeekSmart."
    ],
    note: "Some plans and workspaces do not allow custom servers."
  },
  {
    name: "VS Code",
    copy: { label: "address", value: MCP_URL },
    steps: [
      "Open the command palette and run MCP: Add Server.",
      "Choose HTTP and paste the address.",
      "Name it seeksmart and save it for all projects.",
      "Ask in Copilot Chat."
    ]
  },
  {
    name: "Other apps",
    copy: { label: "settings", value: MCP_CONFIG },
    steps: [
      "Find the MCP settings in your app.",
      "Paste these settings, or only the address if it asks for a URL.",
      "Leave sign-in and keys empty."
    ],
    note: "The app must support remote servers over HTTP."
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
