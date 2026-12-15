/**
 * The parent's writing rules for every book ("Mama, not Mommy", "no moral at
 * the end"), kept on the profile at `users/{uid}.writingRules`.
 *
 * This route is their only writer (the Firestore rules keep the field
 * read-only to the client), so every rule stored has been cleaned: task-like
 * rules refused, at most ACCOUNT_RULES_MAX, each capped in length. Living on
 * the profile doc, they are in the GDPR export (`profile`) and erased with it.
 */
import express, { type Express, type Response } from "express";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { z } from "zod";
import type { AuthedRequest } from "./auth";
import { ensureAdmin } from "./storage";
import { ACCOUNT_RULES_MAX_CHARS, cleanAccountRules } from "../../books-frontend/src/core/story/accountRules";

export interface StoredWritingRules {
  text: string;
  updatedAt: number;
}

/**
 * The account's rules, for the writing steps. A failed read gives none: the
 * book's own rules still hold, and a story is not refused for want of them.
 */
export async function readWritingRules(uid: string | undefined): Promise<string> {
  if (!uid) return "";
  try {
    ensureAdmin();
    const snap = await getFirestore().doc(`users/${uid}`).get();
    const stored = snap.get("writingRules") as Partial<StoredWritingRules> | undefined;
    return typeof stored?.text === "string" ? cleanAccountRules(stored.text).text : "";
  } catch (err) {
    console.warn("[writingRules] read failed", err);
    return "";
  }
}

const bodySchema = z.object({ text: z.string().max(ACCOUNT_RULES_MAX_CHARS * 2) });

export function registerWritingRulesRoutes(app: Express): void {
  const json = express.json({ limit: "64kb" });

  /** Save (or clear, with empty text) the account's rules; answers with what was kept and what was left out. */
  app.post("/account/writing-rules", json, async (req: AuthedRequest, res: Response) => {
    const parsed = bodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { message: "Couldn't read those rules." } });
      return;
    }
    try {
      ensureAdmin();
      const clean = cleanAccountRules(parsed.data.text);
      await getFirestore()
        .doc(`users/${req.uid!}`)
        .set(
          {
            writingRules: clean.text ? { text: clean.text, updatedAt: Date.now() } : FieldValue.delete(),
            updatedAt: Date.now(),
          },
          { merge: true },
        );
      res.json({ text: clean.text, rules: clean.rules, refused: clean.refused, dropped: clean.dropped });
    } catch (err) {
      console.warn("[writingRules] save failed", err);
      res.status(500).json({ error: { message: "Couldn't save your rules." } });
    }
  });
}
