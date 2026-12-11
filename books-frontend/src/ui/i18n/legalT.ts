"use client";

/**
 * Translator for the consumer-law copy (`checkout.legal`, `contracts`), usable
 * without a `NextIntlClientProvider` (the studio has none app-wide).
 *
 * The language is the browser's, limited to PUBLISHED locales, the same rule
 * as the Chat studio's labels (`ui/guide/intl.tsx`). So a statutory text is
 * never shown in an unreviewed draft translation: while `de` is unpublished,
 * German buyers see the English wording.
 */
import { createTranslator } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";
import { isPublished } from "../../core/i18n/publish";

type Messages = typeof en;
const CATALOGUES: Record<string, Messages> = { en, de: de as unknown as Messages };

/** The UI language for legal copy: browser language when published, else English. */
export function legalUiLocale(): string {
  if (typeof navigator === "undefined") return "en";
  const language = navigator.language?.slice(0, 2).toLowerCase() ?? "en";
  return CATALOGUES[language] && isPublished(language) ? language : "en";
}

export function translatorFor(locale: string) {
  return createTranslator({
    locale,
    messages: CATALOGUES[locale] ?? en,
    // A key missing from a draft catalogue falls back to the English text.
    getMessageFallback: ({ key, namespace }) => {
      const path = [namespace, key].filter(Boolean).join(".").split(".");
      let node: unknown = en;
      for (const part of path) node = (node as Record<string, unknown> | undefined)?.[part];
      return typeof node === "string" ? node : path.join(".");
    },
    onError: () => {},
  });
}

export type LegalTranslator = ReturnType<typeof translatorFor>;

/** `{ t, locale }` for the consumer-law copy. `t("checkout.legal.buyNow")`. */
export function useLegalT(): { t: LegalTranslator; locale: string } {
  // English on the server and the first client render, then the browser's
  // language: reading `navigator` during render would mismatch on hydration.
  const [locale, setLocale] = useState("en");
  useEffect(() => setLocale(legalUiLocale()), []);
  return useMemo(() => ({ t: translatorFor(locale), locale }), [locale]);
}
