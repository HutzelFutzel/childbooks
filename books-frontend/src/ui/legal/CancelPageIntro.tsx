"use client";

import { useLegalT } from "../i18n/legalT";

/** Heading + intro of `/cancel`, in the visitor's (published) language. */
export function CancelPageIntro() {
  const { t } = useLegalT();
  return (
    <header className="mb-8">
      <h1 className="font-editorial text-3xl font-semibold tracking-tight text-ink-900 sm:text-4xl">
        {t("contracts.pageTitle")}
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-ink-600 sm:text-base">{t("contracts.pageIntro")}</p>
    </header>
  );
}
