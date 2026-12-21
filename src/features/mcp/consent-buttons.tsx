"use client";

import { useState, useTransition } from "react";
import { decideAuthorizationAction } from "@/server/oauth/consent-actions";

export function ConsentButtons({ id }: { id: string }) {
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<"allow" | "cancel" | null>(null);
  const [isPending, startTransition] = useTransition();

  function decide(approve: boolean) {
    setError(null);
    setChoice(approve ? "allow" : "cancel");
    startTransition(async () => {
      const result = await decideAuthorizationAction({ approve, id });
      if ("error" in result) {
        setError(result.error);
        setChoice(null);
        return;
      }
      // A plain navigation: forms may only post to SeekSmart (form-action 'self').
      window.location.assign(result.redirectTo);
    });
  }

  return (
    <div className="mt-8">
      <div className="flex flex-wrap gap-3">
        <button className="btn btn-primary btn-lg" disabled={isPending || choice !== null} onClick={() => decide(true)} type="button">
          {choice === "allow" ? "Connecting" : "Allow"}
        </button>
        <button className="btn btn-ghost btn-lg" disabled={isPending || choice !== null} onClick={() => decide(false)} type="button">
          {choice === "cancel" ? "Cancelling" : "Cancel"}
        </button>
      </div>
      {error ? (
        <p className="mt-4 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
