"use client";

import { useEffect } from "react";
import { backendFetch } from "../../platform/backend";

/**
 * Renders nothing. Mounted only when some customer story has no translation for
 * the page's language yet: it tells the backend once per browser session, so the
 * translation is made in the background and the NEXT visitor gets it from the
 * cache. This visitor is never made to wait — the page already shows the
 * originals — and the request carries nothing but the language, so it can't be
 * used to choose what gets translated.
 */
export function StoryTranslationEnsure({ locale }: { locale: string }) {
  useEffect(() => {
    const key = `story-translations-ensure:${locale}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, String(Date.now()));
    } catch {
      // Storage blocked: ask anyway; the server rate-limits.
    }
    void backendFetch("/public/story-translations/ensure", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale }),
      background: true,
      keepalive: true,
    }).catch(() => {});
  }, [locale]);
  return null;
}
