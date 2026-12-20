"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { createMcpKeyAction, revokeMcpKeyAction } from "@/server/mcp/key-actions";
import { claudeCodeCommand } from "@/shared/mcp";
import {
  addDays,
  latestExpiryDay,
  MCP_KEY_LIMIT,
  MCP_KEY_NAME_MAX,
  toDay,
  type McpKeySummary
} from "@/shared/mcp-keys";
import { CopyField } from "./copy-field";

const UNREACHABLE = "That did not go through. Check your connection and try again.";

const dayFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const formatDay = (value: string) => dayFormat.format(new Date(value));

/** `today` comes from the server so both sides render the same dates. */
export function KeyManager({ initialKeys, today }: { initialKeys: McpKeySummary[]; today: string }) {
  const [keys, setKeys] = useState(initialKeys);
  const [newKey, setNewKey] = useState<string | null>(null);

  return (
    <div className="grid gap-16 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-20">
      <section aria-labelledby="new-key">
        <h2 className="h3" id="new-key">
          {newKey ? "Copy it now" : "New key"}
        </h2>
        {newKey ? (
          <NewKey onDone={() => setNewKey(null)} value={newKey} />
        ) : (
          <CreateForm
            onCreated={(key, current) => {
              setNewKey(key);
              setKeys(current);
            }}
            today={today}
          />
        )}
      </section>

      <section aria-labelledby="your-keys">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="h3" id="your-keys">
            Your keys
          </h2>
          <span className="font-mono text-sm text-ink/50 tabular">
            {keys.filter(({ isExpired }) => !isExpired).length}/{MCP_KEY_LIMIT} active
          </span>
        </div>
        {keys.length > 0 ? (
          <ul className="row-list mt-6">
            {keys.map((key) => (
              <KeyRow item={key} key={key.id} onRevoked={setKeys} />
            ))}
          </ul>
        ) : (
          <p className="mt-6 border-y border-ink/10 py-8 text-ink/60">No keys yet. Your first one will show up here.</p>
        )}
      </section>
    </div>
  );
}

function CreateForm({
  onCreated,
  today
}: {
  onCreated: (key: string, current: McpKeySummary[]) => void;
  today: string;
}) {
  const now = new Date(today);
  const latest = latestExpiryDay(now);
  const presets = [
    { day: addDays(now, 7), label: "1 week" },
    { day: addDays(now, 30), label: "30 days" },
    { day: addDays(now, 90), label: "90 days" },
    { day: latest, label: "6 months" }
  ];
  const [expiresOn, setExpiresOn] = useState(presets[2].day);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "");
    setError(null);
    startTransition(async () => {
      try {
        const result = await createMcpKeyAction({ expiresOn, name });
        if ("key" in result) onCreated(result.key, result.keys);
        else setError(result.error);
      } catch {
        setError(UNREACHABLE);
      }
    });
  }

  return (
    <form className="mt-6 grid gap-6" onSubmit={submit}>
      <div>
        <label className="field-label" htmlFor="key-name">
          Where will you use it?
        </label>
        <input
          autoComplete="off"
          className="field mt-2"
          id="key-name"
          maxLength={MCP_KEY_NAME_MAX}
          name="name"
          placeholder="Claude on my laptop"
          required
        />
      </div>
      <div>
        <label className="field-label" htmlFor="key-expiry">
          Works until
        </label>
        <div aria-label="Quick choices" className="mt-2 flex flex-wrap gap-2" role="group">
          {presets.map((preset) => (
            <button
              aria-pressed={preset.day === expiresOn}
              className="chip"
              data-active={preset.day === expiresOn ? "true" : undefined}
              key={preset.label}
              onClick={() => setExpiresOn(preset.day)}
              type="button"
            >
              {preset.label}
            </button>
          ))}
        </div>
        <input
          className="field mt-3"
          id="key-expiry"
          max={latest}
          min={toDay(now)}
          onChange={(event) => setExpiresOn(event.target.value)}
          required
          type="date"
          value={expiresOn}
        />
        <p className="mt-2 text-sm text-ink/60">Any day up to six months from now.</p>
      </div>
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <button className="btn btn-primary btn-lg w-fit" disabled={isPending} type="submit">
        <Plus aria-hidden="true" size={18} />
        {isPending ? "Creating" : "Create key"}
      </button>
    </form>
  );
}

function NewKey({ onDone, value }: { onDone: () => void; value: string }) {
  return (
    <div className="mt-4 grid gap-6" role="status">
      <p className="text-ink/60">This is the only time we show it. Treat it like a password.</p>
      <div>
        <p className="field-label mb-2">Your key</p>
        <CopyField label="key" value={value} />
      </div>
      <div>
        <p className="field-label mb-2">Or connect Claude Code with it</p>
        <CopyField label="command" value={claudeCodeCommand(value)} />
      </div>
      <button className="btn btn-ghost w-fit" onClick={onDone} type="button">
        I have saved it
      </button>
    </div>
  );
}

function KeyRow({
  item,
  onRevoked
}: {
  item: McpKeySummary;
  onRevoked: (current: McpKeySummary[]) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function revoke() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await revokeMcpKeyAction(item.id);
        if ("error" in result) setError(result.error);
        else onRevoked(result.keys);
      } catch {
        setError(UNREACHABLE);
      }
    });
  }

  return (
    <li className="row-item grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-5">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-lg font-semibold [overflow-wrap:anywhere]">{item.name}</span>
          {item.isExpired ? <span className="tag tag-danger">Expired</span> : null}
        </p>
        <p className="mt-1 text-sm text-ink/60">
          <span className="font-mono">ssk_…{item.hint}</span>
          {` · ${item.isExpired ? "Ended" : "Until"} ${formatDay(item.expiresAt)} · `}
          {item.lastUsedAt ? `Last used ${formatDay(item.lastUsedAt)}` : "Never used"}
        </p>
        {error ? (
          <p className="mt-1 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {confirming ? (
        <div className="flex gap-2">
          <button className="btn btn-primary btn-sm" disabled={isPending} onClick={revoke} type="button">
            {isPending ? "Removing" : "Yes, stop it"}
          </button>
          <button className="btn btn-ghost btn-sm" disabled={isPending} onClick={() => setConfirming(false)} type="button">
            Keep
          </button>
        </div>
      ) : (
        <button
          aria-label={`${item.isExpired ? "Remove" : "Revoke"} ${item.name}`}
          className="btn btn-ghost btn-sm"
          onClick={() => setConfirming(true)}
          type="button"
        >
          {item.isExpired ? "Remove" : "Revoke"}
        </button>
      )}
    </li>
  );
}
