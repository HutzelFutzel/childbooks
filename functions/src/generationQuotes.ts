/**
 * Stored generation quotes: the estimate behind a scoped "Draw … · about N
 * Sparks" button, written down so the worker can hold the charge to it.
 *
 * Issued here, consumed per unit by `expandJob` (see {@link consumeQuote}). The
 * documents live at `users/{uid}/generationQuotes/{id}` and are backend-only.
 */
import { createHash, randomUUID } from "node:crypto";
import express, { type Express, type Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import type { AuthedRequest } from "./auth";
import { ensureAdmin } from "./storage";
import { estimateDetailForUser, getBalance, printPrepDue, printPrepShare, referenceGroupFor } from "./sparks";
import { readStoredProject } from "./projectStore";
import { isPrintPrepAction, withPrintPrepKey } from "../../books-frontend/src/core/billing/printPrepCharge";
import { resolveImageModels } from "./modelResolve";
import { getGenerationTuningConfig, getLayoutsConfig, getSparksConfig, loadModelCapabilities } from "./appConfig";
import { plannedRenderSize, withSizeKey } from "../../books-frontend/src/core/billing/plannedRenderSize";
import type { Project } from "../../books-frontend/src/core/types";
import { normalizeImageTier, type ImageTier } from "../../books-frontend/src/core/config/modelConfig";
import { priceFreezeHoursOf } from "../../books-frontend/src/core/config/sparks";
import { generationTuningFor } from "../../books-frontend/src/core/config/generationTuning";
import { isImageAction, type ImageActionId } from "../../books-frontend/src/core/ai/actions";
import {
  GENERATION_QUOTE_TTL_MS,
  quoteUnitKey,
  type GenerationQuote,
  type GenerationQuotePurpose,
  type GenerationQuoteUnit,
  type QuoteKeyEstimate,
} from "../../books-frontend/src/core/billing/generationQuote";

const UNIT_RE = /^[a-zA-Z0-9_:.-]{1,160}$/;
const PURPOSES: readonly GenerationQuotePurpose[] = ["portraits", "book", "redraw"];
const MAX_UNITS = 200;

function quoteRef(uid: string, id: string) {
  return getFirestore().doc(`users/${uid}/generationQuotes/${id}`);
}

function parseUnits(raw: unknown): GenerationQuoteUnit[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_UNITS) return null;
  const seen = new Set<string>();
  const out: GenerationQuoteUnit[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") return null;
    const { id, action, kind, refs } = entry as Record<string, unknown>;
    if (typeof id !== "string" || !UNIT_RE.test(id) || seen.has(id)) return null;
    if (typeof action !== "string" || !isImageAction(action)) return null;
    if (refs !== undefined && (typeof refs !== "number" || !Number.isInteger(refs) || refs < 0 || refs > 64)) return null;
    const k = kind === "edit" ? "edit" : "fresh";
    seen.add(id);
    out.push({ id, action: action as ImageActionId, kind: k, ...(typeof refs === "number" ? { refs } : {}) });
  }
  return out;
}

/** The planned canvas of each page and cover unit; absent where it can't be planned. */
async function plannedSizes(
  units: GenerationQuoteUnit[],
  project: Project | null,
  tier: ImageTier,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const drawn = units.filter((u) => isPrintPrepAction(u.action));
  if (!project || drawn.length === 0) return out;
  const [capabilities, layouts] = await Promise.all([
    loadModelCapabilities().catch(() => undefined),
    getLayoutsConfig().catch(() => undefined),
  ]);
  const models = new Map<ImageActionId, Awaited<ReturnType<typeof resolveImageModels>>>();
  for (const u of drawn) {
    if (!models.has(u.action)) models.set(u.action, await resolveImageModels(u.action, tier));
    const size = plannedRenderSize(project, u.id, u.action, models.get(u.action)!.imageModel, capabilities, layouts);
    if (size) out.set(u.id, size);
  }
  return out;
}

export function registerGenerationQuoteRoutes(app: Express): void {
  app.post(
    "/ai/generation-quote",
    express.json({ limit: "64kb" }),
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const units = parseUnits(body.units);
        const purpose = PURPOSES.includes(body.purpose as GenerationQuotePurpose)
          ? (body.purpose as GenerationQuotePurpose)
          : null;
        if (typeof body.projectId !== "string" || !body.projectId || !units || !purpose) {
          res.status(400).json({ error: { message: "The generation quote request is invalid." } });
          return;
        }
        const tier: ImageTier = normalizeImageTier(body.tier);
        const uid = req.uid!;
        // A page or cover that is its slot's first render carries the print-prep
        // surcharge. Decided here, from the saved book and the paid-slot ledger,
        // so the quoted number already includes it.
        const project = units.some((u) => isPrintPrepAction(u.action))
          ? await readStoredProject(uid, body.projectId).catch(() => null)
          : null;
        for (const u of units) {
          if (u.kind === "fresh" && (await printPrepDue(uid, project, u.id, u.action))) u.prep = true;
        }
        // A page or cover is priced at the canvas its layout asks for, planned
        // the way the renderer plans it: an inset picture costs less than a spread.
        const sizes = await plannedSizes(units, project, tier);
        // A unit that names its reference count is priced in that count's group,
        // so two portraits of one batch can cost differently (three photos vs none).
        const unitKeys: Record<string, string> = Object.fromEntries(
          await Promise.all(
            units.map(async (u) => {
              const key = withSizeKey(
                quoteUnitKey(
                  u.action,
                  u.kind,
                  u.refs === undefined ? undefined : await referenceGroupFor(u.action, tier, u.refs),
                ),
                sizes.get(u.id),
              );
              return [u.id, u.prep ? withPrintPrepKey(key) : key];
            }),
          ),
        );
        const keys = [...new Set(Object.values(unitKeys))];
        const [balanceBefore, tuning, priced] = await Promise.all([
          getBalance(uid),
          getGenerationTuningConfig(),
          Promise.all(
            keys.map(async (key) => {
              const unit = units.find((u) => unitKeys[u.id] === key)!;
              const outputSize = sizes.get(unit.id);
              const [detail, models] = await Promise.all([
                estimateDetailForUser(uid, unit.action, tier, unit.kind, unit.refs, { printPrep: unit.prep, outputSize }),
                resolveImageModels(unit.action, tier),
              ]);
              const sparks = detail.sparks;
              const prep = unit.prep
                ? await printPrepShare(uid, unit.action, tier, unit.kind, unit.refs, sparks, outputSize)
                : 0;
              return { key, action: unit.action, sparks, prep, model: models.imageModel, estimate: detail.estimate };
            }),
          ),
        ]);
        const byKey = Object.fromEntries(priced.map((p) => [p.key, p.sparks]));
        const prepByKey = Object.fromEntries(priced.filter((p) => p.prep > 0).map((p) => [p.key, p.prep]));
        const maximumSparks = units.reduce((sum, u) => sum + (byKey[unitKeys[u.id]!] ?? 0), 0);
        const estimates: Record<string, QuoteKeyEstimate> = {};
        for (const p of priced) {
          if (!p.estimate) continue;
          const { usd, level, samples, exactSamples, outputSize, sizeMatched, multiplier } = p.estimate;
          estimates[p.key] = {
            usd: Math.round(usd * 1e6) / 1e6,
            level,
            samples,
            exactSamples,
            ...(outputSize ? { outputSize } : {}),
            ...(sizeMatched ? { sizeMatched } : {}),
            ...(multiplier !== 1 ? { multiplier } : {}),
          };
        }
        const configRevision = createHash("sha256")
          .update(
            JSON.stringify(
              priced.map((p) => ({
                key: p.key,
                sparks: p.sparks,
                model: p.model,
                tuning: generationTuningFor(tuning, p.action),
              })),
            ),
          )
          .digest("hex")
          .slice(0, 24);
        const issuedAt = Date.now();
        const quote: GenerationQuote = {
          id: randomUUID(),
          projectId: body.projectId,
          purpose,
          tier,
          configRevision,
          units,
          byKey,
          unitKeys,
          ...(Object.keys(prepByKey).length > 0 ? { prepByKey } : {}),
          maximumSparks,
          balanceBefore,
          balanceAfter: balanceBefore - maximumSparks,
          issuedAt,
          expiresAt: issuedAt + GENERATION_QUOTE_TTL_MS,
        };
        ensureAdmin();
        // The estimate trail is kept for the debug export; the response carries prices only.
        await quoteRef(uid, quote.id).set({
          ...quote,
          consumed: {},
          ...(Object.keys(estimates).length > 0 ? { estimates } : {}),
        });
        res.json(quote);
      } catch (err) {
        res.status(500).json({
          error: { message: (err as Error)?.message ?? "The generation quote could not be created." },
        });
      }
    },
  );

  // "Start with the cover": the reader draws part of a book quote now and the
  // rest later. Freezes the whole quote for the admin's freeze length, once.
  app.post(
    "/ai/generation-quote/freeze",
    express.json({ limit: "8kb" }),
    async (req: AuthedRequest, res: Response) => {
      try {
        const quoteId = (req.body as Record<string, unknown> | undefined)?.quoteId;
        if (typeof quoteId !== "string") {
          res.status(400).json({ error: { message: "The price freeze request is invalid." } });
          return;
        }
        const hours = priceFreezeHoursOf(await getSparksConfig());
        const frozenUntil = await freezeQuote(req.uid!, quoteId, hours * 60 * 60_000);
        if (frozenUntil === null) {
          res.status(409).json({ error: { message: "This price can't be frozen any more. Please check the new one." } });
          return;
        }
        res.json({ frozenUntil });
      } catch (err) {
        res.status(500).json({ error: { message: (err as Error)?.message ?? "The price could not be frozen." } });
      }
    },
  );
}

/**
 * Freeze a book quote so its units can be drawn in parts: the covers now, the
 * pages within `holdMs`. Only an unused, unexpired book quote can be frozen, and
 * only once: asking again returns the same end, so the freeze never stretches.
 * Returns the end, or null when the quote can't be frozen.
 */
export async function freezeQuote(uid: string, quoteId: string, holdMs: number): Promise<number | null> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(quoteId)) return null;
  ensureAdmin();
  const ref = quoteRef(uid, quoteId);
  return getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const quote = snap.data() as GenerationQuote;
    if (quote.purpose !== "book") return null;
    if (typeof quote.frozenUntil === "number") return quote.frozenUntil;
    if (quote.expiresAt <= Date.now() || Object.keys(quote.consumed ?? {}).length > 0) return null;
    const frozenUntil = Date.now() + holdMs;
    tx.update(ref, { frozenUntil, expiresAt: Math.max(quote.expiresAt, frozenUntil) });
    return frozenUntil;
  });
}

/** How long a quote stays good once the reader leaves to buy the Sparks for it. */
const CHECKOUT_QUOTE_HOLD_MS = 2 * 60 * 60_000;

/**
 * Keep a quote's price while the reader is at checkout buying the Sparks for
 * it, so the book starts at the number they saw when they come back. Returns
 * the new expiry, or null when the quote isn't theirs or is already used.
 */
export async function holdQuoteForCheckout(uid: string, quoteId: string): Promise<number | null> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(quoteId)) return null;
  ensureAdmin();
  const ref = quoteRef(uid, quoteId);
  return getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const quote = snap.data() as GenerationQuote;
    // A frozen quote is drawn in parts: buying the Sparks for its pages after the
    // covers is exactly what the freeze is for.
    const used = Object.keys(quote.consumed ?? {}).length > 0;
    if (quote.expiresAt <= Date.now() || (used && typeof quote.frozenUntil !== "number")) return null;
    const expiresAt = Math.max(quote.expiresAt, Date.now() + CHECKOUT_QUOTE_HOLD_MS);
    tx.update(ref, { expiresAt });
    return expiresAt;
  });
}

/**
 * Consume the units of a quote that one job runs, atomically.
 *
 * Returns the settlement caps to persist on the job, and which cap each unit
 * settles against. Throws a reader-facing
 * message when the quote is missing, expired, for another book, does not cover
 * a task, or a unit was already consumed by a different job. Re-expanding the
 * same job (reaper) is idempotent: its own units read as already consumed by it.
 */
export async function consumeQuote(
  uid: string,
  quoteId: string,
  jobId: string,
  projectId: string | undefined,
  taskIds: readonly string[],
): Promise<{
  byKey: Record<string, number>;
  unitKeys: Record<string, string>;
  prepByKey: Record<string, number>;
  units: GenerationQuoteUnit[];
}> {
  ensureAdmin();
  const ref = quoteRef(uid, quoteId);
  return getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error("This price is no longer available. Please check the new one.");
    const quote = snap.data() as GenerationQuote;
    if (projectId && quote.projectId !== projectId) {
      throw new Error("This price belongs to another book.");
    }
    const consumed = { ...(quote.consumed ?? {}) };
    const mine = taskIds.every((id) => consumed[id] === jobId);
    if (!mine && quote.expiresAt <= Date.now()) {
      throw new Error("This price has expired. Please check the new one.");
    }
    const covered = new Set(quote.units.map((u) => u.id));
    for (const id of taskIds) {
      if (!covered.has(id)) throw new Error("This price doesn't cover everything in this batch.");
      if (consumed[id] && consumed[id] !== jobId) {
        throw new Error("This picture has already been started.");
      }
      consumed[id] = jobId;
    }
    tx.update(ref, { consumed });
    return {
      byKey: quote.byKey,
      unitKeys: quote.unitKeys ?? {},
      prepByKey: quote.prepByKey ?? {},
      units: quote.units,
    };
  });
}
