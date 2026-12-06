import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE } from "../../i18n/routing";
import { DEFAULT_LOCALE, findLocale } from "../../core/i18n/locales";
import { pickLegalTextLocale } from "../../core/config/legalTexts";

/**
 * Which language of a legal text to show: an explicit `?lang=` wins, then the
 * visitor's saved language choice, then their browser's `Accept-Language`,
 * then English, then whatever exists.
 */
export async function resolveLegalTextLocale(
  available: readonly string[],
  requested: string | undefined,
): Promise<string | null> {
  const preferred: string[] = [];
  if (requested) preferred.push(requested);
  try {
    const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (saved) preferred.push(saved);
    const accept = (await headers()).get("accept-language") ?? "";
    for (const part of accept.split(",")) {
      const tag = part.split(";")[0]?.trim();
      if (tag && tag !== "*") preferred.push(tag);
    }
  } catch {
    // Outside a request (static generation): fall through to the default.
  }
  return pickLegalTextLocale(available, preferred, DEFAULT_LOCALE);
}

/** "Deutsch" for `de`; the raw code for languages the manifest doesn't know. */
export function legalLocaleName(id: string): string {
  return findLocale(id)?.endonym ?? id.toUpperCase();
}

/** True when the pasted text brings its own top-level heading (so the page doesn't repeat it). */
export function textHasOwnTitle(body: string): boolean {
  const first = body.trimStart().slice(0, 200);
  return /^#\s/.test(first) || /^<h1[\s>]/i.test(first);
}

/** `2027-01-01` → "1 January 2027" in the text's language. */
export function formatLegalDate(iso: string, locale: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
