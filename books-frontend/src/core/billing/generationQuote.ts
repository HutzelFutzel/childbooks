/**
 * A stored estimate the reader confirmed with one tap.
 *
 * The button names what will be drawn and "about N Sparks"; the quote is that
 * promise written down. It lists its units, what each may cost at most, and when
 * it expires. The worker settles every unit against its own number and never
 * above it, and consumes each unit once — so a reload, a double tap or a return
 * URL cannot start or charge the same unit twice.
 *
 * One quote can back several jobs (Draw the book runs the reference sheets, then
 * the pages). Consumption is per unit for that reason.
 */
import type { ImageActionId } from "../ai/actions";
import type { CostSampleKind } from "../config/imageCostStats";
import type { ImageTier } from "../config/modelConfig";

export type GenerationQuotePurpose = "portraits" | "book" | "redraw";

export interface GenerationQuoteUnit {
  /** The task id it will run as: a cast member id, anchor id, spread id or cover id. */
  id: string;
  action: ImageActionId;
  kind: CostSampleKind;
  /** Reference images the render will send (`referencePlan`). Absent prices from every count. */
  refs?: number;
  /** Server-set: this unit is its slot's first render and carries the print-prep surcharge. */
  prep?: boolean;
}

export interface GenerationQuote {
  id: string;
  projectId: string;
  purpose: GenerationQuotePurpose;
  tier: ImageTier;
  /** Hash of the prices and models the numbers came from. */
  configRevision: string;
  units: GenerationQuoteUnit[];
  /** Settlement cap per {@link quoteUnitKey}. */
  byKey: Record<string, number>;
  /** Which `byKey` entry each unit settles against, by unit id. */
  unitKeys?: Record<string, string>;
  /**
   * The share of a `byKey` price that is the print-prep surcharge, for keys that
   * carry it. Settlement drops it when the slot turns out to be paid already.
   */
  prepByKey?: Record<string, number>;
  /**
   * Server-written record of where each `byKey` price came from (the provider
   * cost assumed and which rung of the estimate chain gave it). Absent for flat
   * prices. Kept on the stored quote for the debug export and the admin; the
   * quote route's response leaves it out.
   */
  estimates?: Record<string, QuoteKeyEstimate>;
  maximumSparks: number;
  balanceBefore: number;
  balanceAfter: number;
  issuedAt: number;
  expiresAt: number;
  /**
   * Server-written when the reader started with the covers only: the rest of
   * this quote stays good until then (`expiresAt` moved with it). Set once.
   */
  frozenUntil?: number;
  /** Server-written: which job consumed each unit. */
  consumed?: Record<string, string>;
}

/** Where one quoted price came from. */
export interface QuoteKeyEstimate {
  /** Provider cost of one unit the price assumed, USD (before markup). */
  usd: number;
  /** Rung of the estimate chain: exact, nearest, pooled, model, scaled, rate, fallback. */
  level: string;
  /** Samples behind that rung (0 for rate/fallback). */
  samples: number;
  /** Samples in the exact group. */
  exactSamples: number;
  /** Planned output size the unit was priced at, when known. */
  outputSize?: string;
  /** That size had enough renders to price from; absent = every size pooled. */
  sizeMatched?: boolean;
  /** Plan × campaign multiplier applied on top (absent = 1). */
  multiplier?: number;
}

/** How long a confirmed estimate stays valid, including a trip to buy Sparks or sign up. */
export const GENERATION_QUOTE_TTL_MS = 30 * 60_000;

/**
 * Same key the worker settles against (`functions/src/jobs.ts` → `quoteKey`).
 * `group` is the reference-count group the unit was priced in, when known.
 */
export function quoteUnitKey(action: ImageActionId, kind: CostSampleKind, group?: string): string {
  const base = kind === "edit" ? `${action}:edit` : action;
  return group ? `${base}@r${group}` : base;
}

/** The `byKey` entry one unit of this quote settles against. */
export function quoteKeyForUnit(quote: Pick<GenerationQuote, "unitKeys">, unit: GenerationQuoteUnit): string {
  return quote.unitKeys?.[unit.id] ?? quoteUnitKey(unit.action, unit.kind);
}

export function quoteUnitIds(quote: Pick<GenerationQuote, "units">): string[] {
  return quote.units.map((unit) => unit.id);
}

/** Whether a quote still covers exactly these units of this book. */
export function quoteIsCurrent(
  quote: GenerationQuote,
  args: {
    projectId: string;
    units: readonly Pick<GenerationQuoteUnit, "id" | "action" | "kind" | "refs">[];
    now?: number;
  },
): boolean {
  if (quote.projectId !== args.projectId) return false;
  if (quote.expiresAt <= (args.now ?? Date.now())) return false;
  const line = (u: Pick<GenerationQuoteUnit, "id" | "action" | "kind" | "refs">) =>
    `${u.id}|${quoteUnitKey(u.action, u.kind)}|${u.refs ?? ""}`;
  const want = [...args.units].map(line).sort();
  const have = quote.units.map(line).sort();
  return JSON.stringify(want) === JSON.stringify(have);
}

/**
 * The estimate as the button says it: "about 40", or "about 40–55" when the
 * range is wide. The top is always the quote's maximum.
 */
export function quoteRange(low: number, high: number): { low: number; high: number; wide: boolean } {
  const top = Math.max(0, Math.ceil(high));
  const bottom = Math.max(0, Math.min(top, Math.floor(low)));
  return { low: bottom, high: top, wide: top > 0 && bottom < top * 0.8 };
}

/**
 * The part of a quote that covers these units: the same id and prices, so the
 * worker settles each unit against the number the reader saw. `null` when a
 * unit is not in the quote.
 */
export function quotePart(quote: GenerationQuote, unitIds: readonly string[]): GenerationQuote | null {
  const byId = new Map(quote.units.map((unit) => [unit.id, unit]));
  const units: GenerationQuoteUnit[] = [];
  for (const id of unitIds) {
    const unit = byId.get(id);
    if (!unit) return null;
    units.push(unit);
  }
  const maximumSparks = units.reduce((sum, unit) => sum + (quote.byKey[quoteKeyForUnit(quote, unit)] ?? 0), 0);
  const unitKeys = quote.unitKeys
    ? Object.fromEntries(units.flatMap((unit) => (quote.unitKeys?.[unit.id] ? [[unit.id, quote.unitKeys[unit.id]!]] : [])))
    : undefined;
  const { consumed: _consumed, unitKeys: _keys, ...rest } = quote;
  return {
    ...rest,
    units,
    ...(unitKeys ? { unitKeys } : {}),
    maximumSparks,
    balanceAfter: quote.balanceBefore - maximumSparks,
  };
}

/** What "Start with the cover" draws now: the reference sheets and the covers. */
const COVER_PART_ACTIONS: ReadonlySet<string> = new Set(["anchorImage", "coverIllustration"]);

/**
 * A book quote split for "Start with the cover": the sheets and covers now, the
 * pages later at the same prices. `null` when the quote has no cover or no page
 * to leave for later, so there is nothing to split.
 */
export function coversFirstSplit(quote: GenerationQuote): { covers: GenerationQuote; pages: GenerationQuote } | null {
  if (quote.purpose !== "book") return null;
  const now = quote.units.filter((unit) => COVER_PART_ACTIONS.has(unit.action));
  const later = quote.units.filter((unit) => !COVER_PART_ACTIONS.has(unit.action));
  if (!now.some((unit) => unit.action === "coverIllustration") || later.length === 0) return null;
  const covers = quotePart(quote, now.map((unit) => unit.id));
  const pages = quotePart(quote, later.map((unit) => unit.id));
  return covers && pages ? { covers, pages } : null;
}

/**
 * Whether "Start with the cover" is worth offering: the whole book is out of
 * reach, the covers are not, and the split leaves pages for later.
 */
export function offersCoversFirst(quote: GenerationQuote, balance: number): boolean {
  if (balance >= quote.maximumSparks) return false;
  const split = coversFirstSplit(quote);
  return Boolean(split && balance >= split.covers.maximumSparks);
}

/**
 * The frozen pages' quote, for the units the book still needs: the frozen
 * prices when every unit is one the freeze holds and it has not ended, else
 * `null` (a fresh price).
 */
export function frozenPagesQuote(
  freeze: { quote: GenerationQuote; until: number } | undefined,
  units: readonly Pick<GenerationQuoteUnit, "id" | "action">[],
  now = Date.now(),
): GenerationQuote | null {
  if (!freeze || freeze.until <= now || units.length === 0) return null;
  const held = new Map(freeze.quote.units.map((unit) => [unit.id, unit.action]));
  if (!units.every((unit) => held.get(unit.id) === unit.action)) return null;
  const part = quotePart(freeze.quote, units.map((unit) => unit.id));
  return part ? { ...part, expiresAt: freeze.until, frozenUntil: freeze.until } : null;
}
