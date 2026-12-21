"use client";

import { useState, useTransition } from "react";
import { revokeConnectionAction } from "@/server/oauth/consent-actions";
import type { OAuthConnectionSummary } from "@/shared/oauth";

const UNREACHABLE = "That did not go through. Check your connection and try again.";
const dayFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const formatDay = (value: string) => dayFormat.format(new Date(value));

/** Apps connected by signing in (OAuth). Ending one stops every token it holds at once. */
export function ConnectedApps({ initialConnections }: { initialConnections: OAuthConnectionSummary[] }) {
  const [connections, setConnections] = useState(initialConnections);

  return (
    <section aria-labelledby="connected-apps" className="mt-20">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="h3" id="connected-apps">
          Connected apps
        </h2>
        <span className="font-mono text-sm text-ink/50 tabular">{connections.length}</span>
      </div>
      <p className="mt-3 max-w-2xl text-ink/60">
        Apps you connected by signing in, such as Claude or ChatGPT. They need no key, and each lasts up to six months.
      </p>
      {connections.length > 0 ? (
        <ul className="row-list mt-6">
          {connections.map((item) => (
            <ConnectionRow item={item} key={item.id} onRevoked={setConnections} />
          ))}
        </ul>
      ) : (
        <p className="mt-6 border-y border-ink/10 py-8 text-ink/60">
          None yet. Add SeekSmart in your app and sign in, and it shows up here.
        </p>
      )}
    </section>
  );
}

function ConnectionRow({
  item,
  onRevoked
}: {
  item: OAuthConnectionSummary;
  onRevoked: (current: OAuthConnectionSummary[]) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function revoke() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await revokeConnectionAction(item.id);
        if ("error" in result) setError(result.error);
        else onRevoked(result.connections);
      } catch {
        setError(UNREACHABLE);
      }
    });
  }

  return (
    <li className="row-item grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-5">
      <div className="min-w-0">
        <p className="text-lg font-semibold [overflow-wrap:anywhere]">{item.appName}</p>
        <p className="mt-1 text-sm text-ink/60">
          <span className="font-mono [overflow-wrap:anywhere]">{item.appHost}</span>
          {` · Until ${formatDay(item.expiresAt)} · `}
          {item.lastUsedAt ? `Last used ${formatDay(item.lastUsedAt)}` : "Not used yet"}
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
            {isPending ? "Ending" : "Yes, disconnect"}
          </button>
          <button className="btn btn-ghost btn-sm" disabled={isPending} onClick={() => setConfirming(false)} type="button">
            Keep
          </button>
        </div>
      ) : (
        <button
          aria-label={`Disconnect ${item.appName}`}
          className="btn btn-ghost btn-sm"
          onClick={() => setConfirming(true)}
          type="button"
        >
          Disconnect
        </button>
      )}
    </li>
  );
}
