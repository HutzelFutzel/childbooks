"use client";

/**
 * The survey card's own wording (`checkout.survey` in `messages/*.json`).
 *
 * The questions are written by an admin and arrive as they were typed; this is
 * only the chrome around them — skip, send, "2 of 3". Same locale rule as the
 * sign-in surfaces: the browser's language, limited to published locales, and
 * English during server render and hydration so the two never disagree.
 */
import { useSyncExternalStore } from "react";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";
import { isPublished } from "../../core/i18n/publish";

type SurveyCopy = typeof en.checkout.survey;
export type SurveyCopyKey = keyof SurveyCopy;

const CATALOGUES: Record<string, Partial<SurveyCopy>> = {
  en: en.checkout.survey,
  de: de.checkout.survey,
};

function uiLocale(): string {
  if (typeof navigator === "undefined") return "en";
  const language = navigator.language?.slice(0, 2).toLowerCase() ?? "en";
  return CATALOGUES[language] && isPublished(language) ? language : "en";
}

const noSubscribe = () => () => undefined;

/** `t("progress", { n: 1, total: 3 })` → "1 of 3". */
export type SurveyT = (key: SurveyCopyKey, vars?: Record<string, string | number>) => string;

export function surveyT(locale: string): SurveyT {
  const catalogue = { ...en.checkout.survey, ...(CATALOGUES[locale] ?? {}) };
  return (key, vars) => {
    let text = catalogue[key] ?? en.checkout.survey[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
    return text;
  };
}

/** The language the card is shown in — also what the server translates the questions into. */
export function useSurveyLocale(): string {
  return useSyncExternalStore(noSubscribe, uiLocale, () => "en");
}

export function useSurveyT(): SurveyT {
  return surveyT(useSurveyLocale());
}
