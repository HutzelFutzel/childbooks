"use client";

/**
 * The post-purchase survey, on the order confirmation.
 *
 * This is the one moment a customer is present, finished and well-disposed: the
 * money has gone through, the thing they wanted exists, and there's nothing left
 * for them to do. Anywhere else a question is an interruption.
 *
 * Shown only once the purchase has actually settled and, for print, only when the
 * order is healthy. A customer whose book didn't reach the press is being asked to
 * help with market research while we've broken something, which is the wrong
 * question at the wrong time.
 *
 * How it looks is the survey's own setting (see `ui/surveys/designs`); the way out
 * is deliberately progressive — "don't ask again" appears after a skip and on
 * repeat asks, never on a first card someone might simply answer.
 */
import { useMemo } from "react";
import { itemTypeForPurchaseKind } from "../../core/config/surveys";
import { useLiveSurvey } from "../surveys/controller";
import { SurveyStage } from "../surveys/SurveyStage";

export function SurveyCard({
  kind,
  paymentId,
  projectId,
  /** False until the purchase has settled and, for print, looks healthy. */
  ready,
}: {
  kind: string;
  paymentId: string | null;
  projectId: string | null;
  ready: boolean;
}) {
  const context = useMemo(
    () => ({
      trigger: "purchase" as const,
      itemType: itemTypeForPurchaseKind(kind),
      paymentId: paymentId ?? undefined,
      projectId: projectId ?? undefined,
    }),
    [kind, paymentId, projectId],
  );
  const c = useLiveSurvey({ context, ready });
  if (!c) return null;
  return (
    <div className="mt-8">
      <SurveyStage c={c} />
    </div>
  );
}
