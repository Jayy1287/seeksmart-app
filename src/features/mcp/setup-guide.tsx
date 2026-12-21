"use client";

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { pad } from "@/features/content/slug";
import { claudeCodeCommand, MCP_CONFIG, MCP_CONFIG_WITH_KEY, MCP_URL } from "@/shared/mcp";
import { CopyField } from "./copy-field";

type Client = {
  copy: { label: string; value: string };
  link?: { href: string; label: string };
  name: string;
  note?: string;
  steps: string[];
};

// Steps follow each vendor's own help pages, checked on 21 December 2026. Apps that
// support OAuth sign people in through SeekSmart; the rest use a personal key.
const clients: Client[] = [
  {
    name: "Claude",
    copy: { label: "address", value: MCP_URL },
    link: { href: "https://claude.ai/customize/connectors", label: "Open Claude connectors" },
    steps: [
      "Open Connectors, then choose Add and Add custom connector.",
      "Paste the address and add it. Leave the advanced settings empty.",
      "Choose Connect, sign in to SeekSmart and press Allow.",
      "In a chat, press +, open Connectors and switch SeekSmart on."
    ],
    note: "Works on free plans too. On Team and Enterprise, an owner adds it and each person signs in."
  },
  {
    name: "ChatGPT",
    copy: { label: "address", value: MCP_URL },
    steps: [
      "On chatgpt.com, open Settings and find where to add your own app or MCP server.",
      "Paste the address and choose OAuth as the sign-in method.",
      "Sign in to SeekSmart when asked and press Allow.",
      "Turn SeekSmart on in a chat and ask your question."
    ],
    note: "Which ChatGPT plans can add their own servers keeps changing. If you cannot find the option, ask your workspace admin."
  },
  {
    name: "Claude Code",
    copy: { label: "command", value: claudeCodeCommand() },
    steps: [
      "Run the command in a terminal.",
      "Start Claude Code, type /mcp, choose seeksmart and then Authenticate.",
      "Sign in to SeekSmart in the browser that opens and press Allow."
    ],
    note: "Prefer a key? Create one in your dashboard; it shows the command with the key in it."
  },
  {
    name: "VS Code",
    copy: { label: "settings", value: MCP_CONFIG },
    steps: [
      "Run MCP: Open User Configuration from the command palette.",
      "Add the seeksmart entry from these settings.",
      "Start the server when asked, sign in to SeekSmart and press Allow.",
      "Ask in Copilot Chat."
    ]
  },
  {
    name: "Other apps",
    copy: { label: "settings", value: MCP_CONFIG_WITH_KEY },
    steps: [
      "If your app can sign in to MCP servers (OAuth), just give it the address.",
      "Otherwise create a key in your dashboard, paste these settings and replace YOUR_KEY.",
      "If it asks for a header, use Authorization with Bearer and your key."
    ],
    note: "Keep keys out of files you share or commit."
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
