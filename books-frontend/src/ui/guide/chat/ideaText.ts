"use client";

import { useLocale } from "next-intl";
import type { GuideIdea } from "../../../core/guide/agent/ideas";
import { baseLanguage } from "../../../core/languages";
import type { GuideMessage } from "../../../core/guide/session";
import { useGuideT } from "../intl";

const names = new Map<string, Intl.DisplayNames | null>();

/** A book language's name in the reader's language ("French", "Französisch"). */
export function languageLabel(lang: string, locale: string): string {
  if (!names.has(locale)) {
    try {
      names.set(locale, new Intl.DisplayNames([locale], { type: "language" }));
    } catch {
      names.set(locale, null);
    }
  }
  const base = baseLanguage(lang);
  return names.get(locale)?.of(base) ?? base;
}

/** A suggestion's words, with the person and the language it is about filled in. */
export function useIdeaText(): (idea: Pick<GuideIdea, "id" | "vars">) => string {
  const t = useGuideT("ideas");
  const locale = useLocale();
  return (idea) =>
    t(idea.id, {
      name: idea.vars?.name ?? "",
      language: idea.vars?.language ? languageLabel(idea.vars.language, locale) : "",
    });
}

/** How far the chips have turned: one step for each thing the reader has said. */
export function ideaSeed(messages: readonly GuideMessage[] | undefined): number {
  return (messages ?? []).filter((message) => message.role === "reader").length;
}
