"use client";

import { useEffect } from "react";
import { MotionButton } from "@/components/motion/motion-button";
import { capturePostHogEvent } from "@/features/analytics/posthog-client";
import { AUDIT_RULE_VERSION } from "@/shared/recommendations/audit";

type AuditAnalyticsEventName =
  | "audit_start_viewed"
  | "audit_questions_viewed"
  | "audit_step_completed"
  | "audit_questions_submitted"
  | "audit_results_viewed"
  | "audit_unlock_viewed";

type AuditAnalyticsPayload = {
  event: AuditAnalyticsEventName;
  version: string;
  properties?: Record<string, string | number | boolean | string[]>;
};

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
  }
}

export function AuditAnalyticsEvent({
  event,
  properties
}: {
  event: AuditAnalyticsEventName;
  properties?: AuditAnalyticsPayload["properties"];
}) {
  useEffect(() => {
    trackAuditEvent(event, properties);
  }, [event, properties]);

  return null;
}

export function AuditSubmitButton() {
  return (
    <MotionButton
      className="btn btn-primary btn-lg"
      onClick={() => trackAuditEvent("audit_questions_submitted")}
      type="submit"
    >
      Generate audit result
    </MotionButton>
  );
}

export function trackAuditEvent(
  event: AuditAnalyticsEventName,
  properties?: AuditAnalyticsPayload["properties"]
) {
  const payload: AuditAnalyticsPayload = {
    event,
    version: AUDIT_RULE_VERSION,
    properties
  };

  window.dispatchEvent(
    new CustomEvent("seeksmart:analytics", {
      detail: payload
    })
  );
  window.dataLayer?.push(payload as unknown as Record<string, unknown>);
  capturePostHogEvent(event, {
    audit_version: payload.version,
    ...properties
  });
}
