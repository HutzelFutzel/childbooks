/**
 * Ad spend entries (`adSpend/{id}`) and their admin routes. Gated by
 * `marketing.links` (reads `read`, writes `write`); the Channels report reads
 * them server-side under its own permission.
 */
import express, { type Express, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { getFirestore } from "firebase-admin/firestore";
import { ZodError } from "zod";
import { ensureAdmin } from "./storage";
import {
  MAX_AD_SPEND_ENTRIES,
  adSpendInputSchema,
  normalizeAdSpendEntry,
  type AdSpendEntry,
} from "../../books-frontend/src/core/config/adSpend";

const COLLECTION = "adSpend";

function db() {
  ensureAdmin();
  return getFirestore();
}

export async function listAdSpend(): Promise<AdSpendEntry[]> {
  const snap = await db().collection(COLLECTION).orderBy("fromDay", "desc").limit(MAX_AD_SPEND_ENTRIES).get();
  return snap.docs
    .map((d) => normalizeAdSpendEntry(d.data(), d.id))
    .filter((e): e is AdSpendEntry => e !== null);
}

function handleError(res: Response, err: unknown): void {
  if (err instanceof ZodError) {
    res.status(400).json({ error: { message: err.issues[0]?.message ?? "Some fields are invalid." } });
    return;
  }
  console.error("[adSpend]", err);
  res.status(500).json({ error: { message: "Something went wrong. Try again." } });
}

export function registerAdSpendRoutes(app: Express): void {
  const json = express.json({ limit: "64kb" });

  app.get("/admin/link-spend", async (_req: Request, res: Response) => {
    try {
      res.json({ entries: await listAdSpend() });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/admin/link-spend", json, async (req: Request, res: Response) => {
    try {
      const input = adSpendInputSchema.parse(req.body);
      const id = randomUUID();
      const by = (req as Request & { uid?: string }).uid ?? null;
      await db().doc(`${COLLECTION}/${id}`).set({ ...input, campaign: input.campaign?.trim() || null, createdAt: Date.now(), createdBy: by });
      res.json({ entry: normalizeAdSpendEntry(input, id) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete("/admin/link-spend/:id", async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id ?? "");
      if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) {
        res.status(400).json({ error: { message: "Unknown entry." } });
        return;
      }
      await db().doc(`${COLLECTION}/${id}`).delete();
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });
}
