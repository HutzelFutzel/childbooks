/**
 * Customer stories — real quotes from real customers, shown on the landing page.
 *
 * TWO documents, because the full record carries things that must never be
 * public (mirrors the plans/products pattern):
 *   - PRIVATE `adminSettings/customerStories` — {@link CustomerStoriesConfig}:
 *     every story incl. drafts, the consent flag and the internal source note.
 *     Clients are denied by the Firestore rules; only the admin backend reads it.
 *   - PUBLIC  `appConfig/customerStories` — {@link PublicCustomerStories}: only
 *     the PUBLISHED stories, reduced to what the page renders. Derived on every
 *     save, so a draft or a consent note can never leak through a world-readable
 *     doc.
 *
 * Integrity rule enforced in {@link normalizeCustomerStory}: a story can only
 * be published when the customer's permission is recorded AND it has a quote
 * and an author. The admin UI mirrors this, but the rule lives here so the
 * backend can't be bypassed.
 *
 * The star rating is optional per story (1–5). Absent means "no stars shown";
 * it is never defaulted, so a story never displays a score nobody gave.
 *
 * ── Languages & translation ────────────────────────────────────────────────
 * A story's wording is ORIGINAL: whatever language the customer wrote it in,
 * recorded in `language`. Visitors on another site language see a machine
 * translation (cached in Firestore, see `functions/src/storyTranslations.ts`)
 * — always labelled as a translation and always shown together with the
 * untouched original, so nobody mistakes our wording for the customer's.
 *
 * A translation is only ever shown when its `sourceHash` equals the hash of the
 * story AS IT IS NOW ({@link storySourceHash}). That check, made at render time,
 * is what guarantees an edited quote can never appear with its old translation,
 * whatever state the background jobs are in.
 */
import { z } from "zod";
import { LOCALES_WITH_CATALOGUE } from "../i18n/publish";

/** Upper bound on stored stories (a quote strip, not a review archive). */
export const MAX_CUSTOMER_STORIES = 60;
export const STORY_QUOTE_MAX = 400;
export const STORY_AUTHOR_MAX = 60;
export const STORY_DETAIL_MAX = 80;
export const STORY_SOURCE_MAX = 200;

export const STORY_RATING_MIN = 1;
export const STORY_RATING_MAX = 5;

/** A translation may run longer than its source (German especially). */
export const TRANSLATION_QUOTE_MAX = STORY_QUOTE_MAX * 2;
export const TRANSLATION_DETAIL_MAX = STORY_DETAIL_MAX * 2;

/** Languages an admin can mark a story as written in. */
export const STORY_LANGUAGE_IDS = ["en", "de", "fr", "es", "it", "nl", "pt", "pl", "tr"] as const;

/**
 * The site languages a story is translated INTO: every language with a message
 * catalogue, not just the published ones, so a language is already translated
 * the day it goes live rather than on its first visitor.
 */
export const STORY_TRANSLATION_LOCALES: readonly string[] = LOCALES_WITH_CATALOGUE;

export interface CustomerStory {
  /** Stable id so reordering/editing never loses a row. */
  id: string;
  quote: string;
  /** How the customer wants to be named, e.g. "Lena M.". Never translated. */
  author: string;
  /** Optional context line, e.g. "Mum of two, Berlin". Empty = none. */
  detail: string;
  /**
   * The language the quote was written in (primary language subtag, e.g. "de").
   * Empty = not set: the story still shows as written, it just can't be translated.
   */
  language: string;
  /** Whole stars 1–5; undefined = no rating shown for this story. */
  rating?: number;
  published: boolean;
  /** ADMIN-ONLY: the customer agreed to be quoted publicly. Required to publish. */
  consent: boolean;
  /** ADMIN-ONLY: where the quote came from (email date, support ticket, …). */
  source: string;
}

export interface CustomerStoriesConfig {
  version: 1;
  stories: CustomerStory[];
  updatedAt: number;
  /** Who saved last — translation costs are booked against this account. */
  updatedBy?: string;
}

/** What the landing page is allowed to know about a published story. */
export interface PublicCustomerStory {
  id: string;
  quote: string;
  author: string;
  detail?: string;
  rating?: number;
  /** Original language; absent when the admin never set one. */
  language?: string;
  /** Fingerprint of language + quote + detail, to validate cached translations. */
  sourceHash?: string;
}

export interface PublicCustomerStories {
  version: 1;
  stories: PublicCustomerStory[];
  updatedAt: number;
}

export function createDefaultCustomerStoriesConfig(): CustomerStoriesConfig {
  return { version: 1, stories: [], updatedAt: 0 };
}

export function createDefaultPublicCustomerStories(): PublicCustomerStories {
  return { version: 1, stories: [], updatedAt: 0 };
}

/** A blank draft row for the admin "Add story" button. */
export function createBlankCustomerStory(id: string): CustomerStory {
  return {
    id,
    quote: "",
    author: "",
    detail: "",
    language: "",
    published: false,
    consent: false,
    source: "",
  };
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** Whole number 1–5, or undefined (also for 0/blank/garbage — "no rating"). */
export function normalizeStoryRating(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  const r = Math.round(n);
  return r >= STORY_RATING_MIN && r <= STORY_RATING_MAX ? r : undefined;
}

// ---- Languages ----------------------------------------------------------------

/** Primary language subtag, lower-cased: `en-GB` → `en`, `pt_BR` → `pt`. "" when unusable. */
export function baseLanguage(tag: unknown): string {
  if (typeof tag !== "string") return "";
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return /^[a-z]{2,3}$/.test(primary) ? primary : "";
}

/**
 * True when two tags are the same language. Regional variants count as the same
 * (`en-GB` and `en` need no translation); an unknown language is never "the same"
 * as anything, so it is never silently treated as already translated.
 */
export function sameLanguage(a: unknown, b: unknown): boolean {
  const x = baseLanguage(a);
  return x !== "" && x === baseLanguage(b);
}

/** Stored language: the primary subtag, or "" when blank/invalid. */
export function normalizeStoryLanguage(v: unknown): string {
  return baseLanguage(v);
}

/** The site languages this story must be translated into. Empty when its language is unset. */
export function translationTargets(story: { language?: string }): string[] {
  const lang = baseLanguage(story.language);
  if (!lang) return [];
  return STORY_TRANSLATION_LOCALES.filter((l) => !sameLanguage(l, lang));
}

// ---- Source fingerprint -------------------------------------------------------

/**
 * A fast, deterministic 53-bit string hash (cyrb53). Not a security primitive —
 * it only detects "the source text changed" — and it is pure TypeScript so the
 * browser, the Next server and the Functions runtime all compute the same value
 * with no `crypto` dependency.
 */
function cyrb53(input: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/** Fingerprint of everything a translation is derived from. */
export function storySourceHash(story: { language?: string; quote: string; detail?: string }): string {
  return cyrb53(`${baseLanguage(story.language)}\u0000${story.quote}\u0000${story.detail ?? ""}`);
}

/** A string safe to use as a Firestore document id, for any story id. */
export function storyKey(id: string): string {
  return cyrb53(id);
}

// ---- Normalisation ------------------------------------------------------------

export function normalizeCustomerStory(input: unknown, fallbackId: string): CustomerStory {
  const s = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const quote = str(s.quote, STORY_QUOTE_MAX);
  const author = str(s.author, STORY_AUTHOR_MAX);
  const consent = s.consent === true;
  const story: CustomerStory = {
    id: str(s.id, 80) || fallbackId,
    quote,
    author,
    detail: str(s.detail, STORY_DETAIL_MAX),
    language: normalizeStoryLanguage(s.language),
    published: s.published === true && consent && quote.length > 0 && author.length > 0,
    consent,
    source: str(s.source, STORY_SOURCE_MAX),
  };
  const rating = normalizeStoryRating(s.rating);
  if (rating !== undefined) story.rating = rating;
  return story;
}

export function normalizeCustomerStoriesConfig(input: unknown): CustomerStoriesConfig {
  const out = createDefaultCustomerStoriesConfig();
  if (!input || typeof input !== "object") return out;
  const raw = (input as { stories?: unknown; updatedAt?: unknown }).stories;
  if (Array.isArray(raw)) {
    const seen = new Set<string>();
    raw.slice(0, MAX_CUSTOMER_STORIES).forEach((item, i) => {
      let story = normalizeCustomerStory(item, `story-${i + 1}`);
      // Ids are React keys and the drag/edit handle: never allow duplicates.
      if (seen.has(story.id)) story = { ...story, id: `${story.id}-${i + 1}` };
      seen.add(story.id);
      out.stories.push(story);
    });
  }
  const at = (input as { updatedAt?: unknown }).updatedAt;
  out.updatedAt = typeof at === "number" && Number.isFinite(at) ? at : 0;
  const by = (input as { updatedBy?: unknown }).updatedBy;
  if (typeof by === "string" && by) out.updatedBy = by.slice(0, 128);
  return out;
}

/** Derive the world-readable projection: published stories only, public fields only. */
export function toPublicCustomerStories(config: CustomerStoriesConfig): PublicCustomerStories {
  return {
    version: 1,
    updatedAt: config.updatedAt,
    stories: config.stories
      .filter((s) => s.published)
      .map((s) => {
        const pub: PublicCustomerStory = { id: s.id, quote: s.quote, author: s.author };
        if (s.detail) pub.detail = s.detail;
        if (s.rating !== undefined) pub.rating = s.rating;
        if (s.language) {
          pub.language = s.language;
          pub.sourceHash = storySourceHash(s);
        }
        return pub;
      }),
  };
}

/** Read the public doc defensively (it is world-readable and hand-editable). */
export function normalizePublicCustomerStories(input: unknown): PublicCustomerStories {
  const out = createDefaultPublicCustomerStories();
  if (!input || typeof input !== "object") return out;
  const raw = (input as { stories?: unknown }).stories;
  if (Array.isArray(raw)) {
    raw.slice(0, MAX_CUSTOMER_STORIES).forEach((item, i) => {
      const s = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const quote = str(s.quote, STORY_QUOTE_MAX);
      const author = str(s.author, STORY_AUTHOR_MAX);
      if (!quote || !author) return; // never render a half-empty card
      const pub: PublicCustomerStory = { id: str(s.id, 80) || `story-${i + 1}`, quote, author };
      const detail = str(s.detail, STORY_DETAIL_MAX);
      if (detail) pub.detail = detail;
      const rating = normalizeStoryRating(s.rating);
      if (rating !== undefined) pub.rating = rating;
      const language = normalizeStoryLanguage(s.language);
      if (language) {
        pub.language = language;
        const hash = typeof s.sourceHash === "string" ? s.sourceHash.slice(0, 40) : "";
        if (hash) pub.sourceHash = hash;
      }
      out.stories.push(pub);
    });
  }
  const at = (input as { updatedAt?: unknown }).updatedAt;
  out.updatedAt = typeof at === "number" && Number.isFinite(at) ? at : 0;
  return out;
}

/** Backend validation for the admin PUT (normalisation then enforces the publish rule). */
export const customerStoriesSchema = z.object({
  stories: z
    .array(
      z.object({
        id: z.string().max(80),
        quote: z.string().max(STORY_QUOTE_MAX * 2),
        author: z.string().max(STORY_AUTHOR_MAX * 2),
        detail: z.string().max(STORY_DETAIL_MAX * 2).optional(),
        language: z.string().max(35).optional(),
        rating: z.number().nullable().optional(),
        published: z.boolean().optional(),
        consent: z.boolean().optional(),
        source: z.string().max(STORY_SOURCE_MAX * 2).optional(),
      }),
    )
    .max(MAX_CUSTOMER_STORIES),
});

// ============================================================================
// Translations
// ============================================================================

/** Lifecycle of one story × language translation (private cache record). */
export type StoryTranslationStatus = "running" | "ready" | "failed";

/**
 * PRIVATE cache/work record, `customerStoryTranslations/{storyKey}__{locale}`.
 * Holds the work state (lease, attempts, last error) next to the result, so the
 * admin can see why a translation is missing. Clients are denied by the rules.
 */
export interface StoryTranslationRecord {
  storyId: string;
  locale: string;
  status: StoryTranslationStatus;
  /** Hash of the source this record's text (or pending work) was derived from. */
  sourceHash: string;
  quote: string;
  detail: string;
  /** True when an admin wrote/edited this text; workers never overwrite it while the source is unchanged. */
  override: boolean;
  attempts: number;
  lastError: string;
  /** Lease: a worker owns this record until this time (ms). 0 = unowned. */
  claimedUntil: number;
  provider: string;
  model: string;
  translatedAt: number;
  updatedAt: number;
}

/** One translated story as the public page reads it. */
export interface PublicStoryTranslation {
  quote: string;
  detail?: string;
  sourceHash: string;
  sourceLanguage: string;
}

/** PUBLIC `appConfig/customerStoryTranslations_{locale}`: ready translations of published stories only. */
export interface PublicStoryTranslations {
  version: 1;
  locale: string;
  stories: Record<string, PublicStoryTranslation>;
  updatedAt: number;
}

export function createDefaultPublicStoryTranslations(locale: string): PublicStoryTranslations {
  return { version: 1, locale, stories: {}, updatedAt: 0 };
}

export function normalizePublicStoryTranslations(input: unknown, locale: string): PublicStoryTranslations {
  const out = createDefaultPublicStoryTranslations(locale);
  if (!input || typeof input !== "object") return out;
  const raw = (input as { stories?: unknown }).stories;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [id, item] of Object.entries(raw as Record<string, unknown>)) {
      const t = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const quote = str(t.quote, TRANSLATION_QUOTE_MAX);
      const sourceHash = typeof t.sourceHash === "string" ? t.sourceHash.slice(0, 40) : "";
      const sourceLanguage = baseLanguage(t.sourceLanguage);
      if (!quote || !sourceHash || !sourceLanguage) continue;
      const entry: PublicStoryTranslation = { quote, sourceHash, sourceLanguage };
      const detail = str(t.detail, TRANSLATION_DETAIL_MAX);
      if (detail) entry.detail = detail;
      out.stories[id] = entry;
    }
  }
  const at = (input as { updatedAt?: unknown }).updatedAt;
  out.updatedAt = typeof at === "number" && Number.isFinite(at) ? at : 0;
  return out;
}

/**
 * Check a model's translation before it is stored. Returns the reason it must be
 * rejected, or `null` when it is acceptable. Pure, so the worker and the
 * invariants check share one definition of "a believable translation".
 */
export function translationProblem(
  source: { language?: string; quote: string; detail?: string },
  target: { quote: string; detail: string },
  targetLocale: string,
): string | null {
  const quote = target.quote.trim();
  const detail = target.detail.trim();
  if (!quote) return "The translation is empty.";
  if (quote.length > TRANSLATION_QUOTE_MAX) return "The translation is too long.";
  if (detail.length > TRANSLATION_DETAIL_MAX) return "The translated detail is too long.";
  if (sameLanguage(source.language, targetLocale)) return "Source and target language are the same.";
  if (!source.detail?.trim() && detail) return "A detail line was invented; the source has none.";
  if (source.detail?.trim() && !detail) return "The detail line is missing from the translation.";
  const ratio = quote.length / Math.max(1, source.quote.trim().length);
  if (source.quote.trim().length >= 24 && (ratio < 0.4 || ratio > 2.6)) {
    return "The translation's length is implausible for the source.";
  }
  // Echoing the source back is the commonest silent failure of a translation prompt.
  if (quote === source.quote.trim() && source.quote.trim().length >= 24) {
    return "The translation is identical to the source.";
  }
  return null;
}

/** A language's name in the visitor's language ("German", "Deutsch"); the code itself when unknown. */
export function languageLabel(code: string, displayLocale: string): string {
  try {
    return new Intl.DisplayNames([displayLocale], { type: "language" }).of(baseLanguage(code) || code) ?? code;
  } catch {
    return code;
  }
}

// ---- Render-time selection ----------------------------------------------------

/** One story as the page renders it, after choosing between original and translation. */
export interface DisplayStory {
  id: string;
  author: string;
  rating?: number;
  /** The text to show as the main quote (translated when `translation` is set). */
  quote: string;
  detail?: string;
  /** Language of the shown text when it differs from the page's, for `lang=""`. */
  lang?: string;
  /** Set when `quote`/`detail` are a machine translation; carries the untouched original. */
  translation?: {
    fromLanguage: string;
    originalQuote: string;
    originalDetail?: string;
  };
}

export interface DisplayStories {
  stories: DisplayStory[];
  /** Stories whose language differs from the page's and that have no valid translation yet. */
  untranslated: number;
}

/**
 * Choose, for one visitor locale, what each story shows:
 *   1. written in the visitor's language → the original, as is;
 *   2. a cached translation whose `sourceHash` matches the story NOW → the
 *      translation, flagged as such, with the original alongside;
 *   3. anything else → the original in its own language (tagged with `lang`), and
 *      counted so the page can ask for the missing translation in the background.
 * Never throws and never waits: rendering must not depend on a model.
 */
export function buildDisplayStories(
  stories: readonly PublicCustomerStory[],
  locale: string,
  translations?: PublicStoryTranslations | null,
): DisplayStories {
  let untranslated = 0;
  const out = stories.map<DisplayStory>((s) => {
    const base: DisplayStory = { id: s.id, author: s.author, quote: s.quote };
    if (s.detail) base.detail = s.detail;
    if (s.rating !== undefined) base.rating = s.rating;

    if (!s.language || sameLanguage(s.language, locale)) return base;

    const t = translations?.stories[s.id];
    if (t && s.sourceHash && t.sourceHash === s.sourceHash && sameLanguage(t.sourceLanguage, s.language)) {
      const shown: DisplayStory = {
        ...base,
        quote: t.quote,
        lang: baseLanguage(locale) || undefined,
        translation: { fromLanguage: s.language, originalQuote: s.quote },
      };
      if (t.detail) shown.detail = t.detail;
      else delete shown.detail;
      if (s.detail) shown.translation!.originalDetail = s.detail;
      return shown;
    }

    if (STORY_TRANSLATION_LOCALES.includes(baseLanguage(locale))) untranslated += 1;
    return { ...base, lang: s.language };
  });
  return { stories: out, untranslated };
}

// ---- Work planning (shared by the worker, the sweep, the endpoint and the admin) --

/** Give up automatic retries after this many failed attempts; an admin can still retry by hand. */
export const STORY_TRANSLATION_MAX_ATTEMPTS = 6;
/** Hard ceiling on model translations per rolling day (cost guard against loops and abuse). */
export const STORY_TRANSLATION_DAILY_CAP = 500;
/** How long a worker owns a record before another may take over (a crashed worker's grace). */
export const STORY_TRANSLATION_LEASE_MS = 120_000;

/** Private cache doc id: a hash (story ids may contain "/"), then the locale. */
export function translationDocId(storyId: string, locale: string): string {
  return `${storyKey(storyId)}__${locale}`;
}

/** What an admin sees for one story × language. */
export type StoryTranslationState =
  | "missing" // nothing yet
  | "running" // a worker holds the lease
  | "stalled" // a worker died mid-run; will be picked up again
  | "ready"
  | "edited" // ready, written by an admin
  | "failed"
  | "stale"; // exists, but for older wording of the story

/** Minimum wait before an automatic retry of a failed translation. */
export function storyTranslationBackoffMs(attempts: number): number {
  return Math.min(Math.max(attempts, 1) * 15 * 60_000, 6 * 3_600_000);
}

export function storyTranslationState(
  story: { language?: string; quote: string; detail?: string },
  record: Pick<StoryTranslationRecord, "status" | "sourceHash" | "override" | "claimedUntil"> | null | undefined,
  now: number,
): StoryTranslationState {
  if (!record) return "missing";
  if (record.sourceHash !== storySourceHash(story)) return "stale";
  if (record.status === "ready") return record.override ? "edited" : "ready";
  if (record.status === "failed") return "failed";
  return record.claimedUntil > now ? "running" : "stalled";
}

export interface StoryTranslationWork {
  storyId: string;
  locale: string;
  hash: string;
  /** Attempts already made for this exact source; part of the task id so a retry is a new task. */
  attempts: number;
}

/**
 * Which translations still have to be produced: published stories with a
 * language, into every target locale that is not their own, where nothing usable
 * exists. A failed one is retried after a growing pause and only up to
 * {@link STORY_TRANSLATION_MAX_ATTEMPTS}, unless `force` (an admin asked).
 */
export function planStoryTranslations(
  stories: readonly CustomerStory[],
  records: ReadonlyMap<string, StoryTranslationRecord>,
  now: number,
  opts: { locales?: readonly string[]; force?: boolean } = {},
): StoryTranslationWork[] {
  const work: StoryTranslationWork[] = [];
  for (const story of stories) {
    if (!story.published) continue;
    for (const locale of translationTargets(story)) {
      if (opts.locales && !opts.locales.includes(locale)) continue;
      const record = records.get(translationDocId(story.id, locale)) ?? null;
      const state = storyTranslationState(story, record, now);
      const current = record && state !== "stale" ? record : null;
      if (state === "ready" || state === "edited" || state === "running") continue;
      if (state === "failed" && current) {
        if (!opts.force) {
          if (current.attempts >= STORY_TRANSLATION_MAX_ATTEMPTS) continue;
          if (now - current.updatedAt < storyTranslationBackoffMs(current.attempts)) continue;
        }
      }
      work.push({ storyId: story.id, locale, hash: storySourceHash(story), attempts: current?.attempts ?? 0 });
    }
  }
  return work;
}

/** One row of the admin's translations panel. */
export interface StoryTranslationView {
  storyId: string;
  locale: string;
  state: StoryTranslationState;
  quote: string;
  detail: string;
  attempts: number;
  lastError: string;
  provider: string;
  model: string;
  translatedAt: number;
}
