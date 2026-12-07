"use client";

/**
 * Wording for the sign-in surfaces (the auth dialog and the reset-password
 * page), from the `auth` namespace of `messages/*.json`. Same approach as the
 * guide's `GuideIntl`: there is no app-wide intl provider, so these surfaces
 * bring their own, in the browser's language limited to published locales.
 */
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";
import { isPublished } from "../../core/i18n/publish";
import { authErrorMessage } from "../../state/authStore";

const CATALOGUES: Record<string, { auth: unknown }> = { en, de };

function uiLocale(): string {
  if (typeof navigator === "undefined") return "en";
  const language = navigator.language?.slice(0, 2).toLowerCase() ?? "en";
  return CATALOGUES[language] && isPublished(language) ? language : "en";
}

const noSubscribe = () => () => undefined;

export function AuthIntl({ children }: { children: React.ReactNode }) {
  // English on the server and during hydration, the browser's language right
  // after: reading `navigator` while rendering would make the server HTML and
  // the first client render disagree once a second language is published.
  const locale = useSyncExternalStore(noSubscribe, uiLocale, () => "en");
  const messages = useMemo(
    () => ({ auth: { ...(en.auth as object), ...((CATALOGUES[locale]?.auth as object) ?? {}) } }),
    [locale],
  );
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      {children}
    </NextIntlClientProvider>
  );
}

export function useAuthT() {
  return useTranslations("auth");
}

/**
 * A Firebase / backend auth error in the UI language: the catalogue's line for
 * its code (`auth/invalid-email` → `errors.invalid-email`), else the store's
 * English fallback.
 */
export function useAuthErrorText(): (err: unknown) => string {
  const t = useTranslations("auth.errors");
  return useCallback(
    (err: unknown) => {
      const code = ((err as { code?: string })?.code ?? "").replace(/^auth\//, "");
      return code && t.has(code) ? t(code) : authErrorMessage(err);
    },
    [t],
  );
}
