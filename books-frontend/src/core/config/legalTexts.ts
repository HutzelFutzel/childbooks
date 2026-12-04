/**
 * The **pasted texts** of hosted legal documents (`source: "page"` in
 * `legal.ts`).
 *
 * One Firestore doc per legal document, `legalTexts/{linkId}`, holding one text
 * per language. It is world-readable (the texts are public by nature) so the
 * App Router can render `/legal/{slug}`; writes only go through the
 * admin-gated backend.
 *
 * Every save is also written to the immutable-by-convention archive
 * `legalTexts/{linkId}/versions/{version}__{locale}` (admin-only), so you can
 * show which wording a user accepted under a given version. Edits made while
 * the version stays the same overwrite that version's archive entry — they are
 * treated as corrections. Bump the version for a material change.
 */
import { z } from "zod";

/**
 * How a pasted text is written:
 *   - `markdown`: Markdown (also fine for plain text pasted from a document —
 *     blank lines become paragraphs);
 *   - `html`: HTML as delivered by legal-text generators. Rendered through a
 *     sanitizer, so scripts, styles and event handlers are stripped.
 */
export const LEGAL_TEXT_FORMATS = ["markdown", "html"] as const;
export type LegalTextFormat = (typeof LEGAL_TEXT_FORMATS)[number];

/** Per-language cap. Keeps two long texts well under Firestore's 1 MiB doc limit. */
export const MAX_LEGAL_TEXT_CHARS = 200_000;

export interface LegalText {
  body: string;
  format: LegalTextFormat;
  /** The document version this text was saved under. */
  version: string;
  updatedAt: number;
}

export interface LegalTextsDoc {
  linkId: string;
  /** Keyed by locale id (`en`, `de`, …). */
  texts: Record<string, LegalText>;
  updatedAt: number;
}

/** One archived text, as listed in the admin's version history. */
export interface LegalTextVersionSummary {
  key: string;
  version: string;
  locale: string;
  format: LegalTextFormat;
  savedAt: number;
  chars: number;
}

export interface LegalTextVersion extends LegalTextVersionSummary {
  body: string;
}

export const LEGAL_TEXTS_COLLECTION = "legalTexts";
export const LEGAL_TEXT_VERSIONS_SUBCOLLECTION = "versions";

const LOCALE_RE = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/;

export function isLegalTextLocale(v: unknown): v is string {
  return typeof v === "string" && LOCALE_RE.test(v);
}

function format(v: unknown): LegalTextFormat {
  return v === "html" ? "html" : "markdown";
}

function normalizeText(input: unknown): LegalText | null {
  const t = (input ?? {}) as Partial<LegalText>;
  if (typeof t.body !== "string" || !t.body.trim()) return null;
  return {
    body: t.body.slice(0, MAX_LEGAL_TEXT_CHARS),
    format: format(t.format),
    version: typeof t.version === "string" && t.version ? t.version.slice(0, 40) : "1",
    updatedAt: typeof t.updatedAt === "number" ? t.updatedAt : 0,
  };
}

export function normalizeLegalTextsDoc(linkId: string, input: unknown): LegalTextsDoc {
  const d = (input ?? {}) as Partial<LegalTextsDoc>;
  const texts: Record<string, LegalText> = {};
  if (d.texts && typeof d.texts === "object") {
    for (const [locale, raw] of Object.entries(d.texts)) {
      if (!isLegalTextLocale(locale)) continue;
      const text = normalizeText(raw);
      if (text) texts[locale] = text;
    }
  }
  return {
    linkId,
    texts,
    updatedAt: typeof d.updatedAt === "number" ? d.updatedAt : 0,
  };
}

/** Archive doc id for a version + locale. Versions are free text, so keep them id-safe. */
export function legalTextVersionKey(version: string, locale: string): string {
  const v = version.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 40) || "1";
  return `${v}__${locale}`;
}

export function normalizeLegalTextVersion(key: string, input: unknown): LegalTextVersion {
  const d = (input ?? {}) as Partial<LegalTextVersion>;
  const body = typeof d.body === "string" ? d.body : "";
  return {
    key,
    version: typeof d.version === "string" ? d.version : "",
    locale: typeof d.locale === "string" ? d.locale : "",
    format: format(d.format),
    savedAt: typeof d.savedAt === "number" ? d.savedAt : 0,
    chars: body.length,
    body,
  };
}

/**
 * Pick which language to show: the first preferred locale that has a text,
 * then English, then whatever exists. `null` when there is no text at all.
 */
export function pickLegalTextLocale(
  available: readonly string[],
  preferred: readonly string[],
  fallback = "en",
): string | null {
  for (const p of preferred) {
    if (available.includes(p)) return p;
    const base = p.split("-")[0];
    if (available.includes(base)) return base;
  }
  if (available.includes(fallback)) return fallback;
  return available[0] ?? null;
}

// ---- Validation (backend) --------------------------------------------------

export const legalTextSaveSchema = z.object({
  locale: z.string().regex(LOCALE_RE),
  body: z.string().max(MAX_LEGAL_TEXT_CHARS),
  format: z.enum(LEGAL_TEXT_FORMATS),
});
export type LegalTextSave = z.infer<typeof legalTextSaveSchema>;
