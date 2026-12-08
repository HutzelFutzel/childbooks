"use client";

/**
 * Renders a survey in its design. The one place that knows the three designs
 * exist: hosts (the purchase confirmation, the signup dock, the admin preview)
 * hand it a controller and get the right card, or the quiet line a skip leaves.
 */
import type { SurveyController } from "./controller";
import { surveyT, useSurveyT } from "./copy";
import { SkippedLine } from "./chrome";
import { DeckSurvey } from "./designs/DeckSurvey";
import { StorySurvey } from "./designs/StorySurvey";
import { SparksSurvey } from "./designs/SparksSurvey";

export function SurveyStage({
  c,
  locale,
}: {
  c: SurveyController;
  /** Force the card's own wording into a language — the admin preview's switch. */
  locale?: string;
}) {
  const browserT = useSurveyT();
  const t = locale ? surveyT(locale) : browserT;
  if (c.phase === "gone") return null;
  if (c.phase === "skipped") return <SkippedLine c={c} t={t} />;
  switch (c.presentation) {
    case "story":
      return <StorySurvey c={c} t={t} />;
    case "sparks":
      return <SparksSurvey c={c} t={t} />;
    default:
      return <DeckSurvey c={c} t={t} />;
  }
}
