/**
 * Pasted legal texts — backend for the admin's "Legal & Privacy → Documents"
 * text editor.
 *
 *   - `legalTexts/{linkId}` (world-readable): the current text per language,
 *     rendered by the web app at `/legal/{slug}`.
 *   - `legalTexts/{linkId}/versions/{version}__{locale}` (admin-only): the
 *     archive — what each version said, so consent can be proven later.
 *
 * Every write re-derives `localesWithText` in `appConfig/legal` (a document is
 * only "published" once it has a text) and asks the web app to revalidate the
 * page. All routes are under `/admin` (guarded in `app.ts`) and gated by the
 * `legal.documents` permission in `permissions.ts`.
 */
import express, { type Express, type Request, type Response } from "express";
import { ZodError } from "zod";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { getLegalConfig, refreshLegalTextLocales } from "./appConfig";
import { triggerRevalidate } from "./blog";
import { legalPagePath } from "../../books-frontend/src/core/config/legal";
import {
  LEGAL_TEXTS_COLLECTION,
  LEGAL_TEXT_VERSIONS_SUBCOLLECTION,
  isLegalTextLocale,
  legalTextSaveSchema,
  legalTextVersionKey,
  normalizeLegalTextVersion,
  normalizeLegalTextsDoc,
  type LegalTextVersionSummary,
} from "../../books-frontend/src/core/config/legalTexts";

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function handleError(res: Response, err: unknown): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { message: err.message } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: { message: "Invalid legal text.", issues: err.issues } });
    return;
  }
  res.status(500).json({ error: { message: (err as Error)?.message ?? "Request failed." } });
}

/** Link ids are uuids / role names; anything else (e.g. a decoded `a/b`) would address another path. */
const LINK_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;

function textsRef(linkId: string) {
  if (!LINK_ID_RE.test(linkId)) throw new HttpError(400, "Invalid document id.");
  return getFirestore().collection(LEGAL_TEXTS_COLLECTION).doc(linkId);
}

/** The saved link for an id — texts can only be attached to a saved document. */
async function requireLink(linkId: string) {
  const config = await getLegalConfig();
  const link = config.links.find((l) => l.id === linkId);
  if (!link) throw new HttpError(404, "Save the document list first, then paste its text.");
  return link;
}

async function listVersions(linkId: string): Promise<LegalTextVersionSummary[]> {
  const snap = await textsRef(linkId).collection(LEGAL_TEXT_VERSIONS_SUBCOLLECTION).get();
  return snap.docs
    .map((d) => {
      const { body: _body, ...summary } = normalizeLegalTextVersion(d.id, d.data());
      return summary;
    })
    .sort((a, b) => b.savedAt - a.savedAt);
}

async function revalidateLink(linkId: string): Promise<void> {
  const config = await getLegalConfig();
  const link = config.links.find((l) => l.id === linkId);
  await triggerRevalidate(["/legal", ...(link ? [legalPagePath(link)] : [])]);
}

export function registerLegalTextRoutes(app: Express): void {
  const json = express.json({ limit: "2mb" });

  /** Current texts (all languages) + the version archive of one document. */
  app.get("/admin/legal/texts/:id", async (req: Request, res: Response) => {
    try {
      ensureAdmin();
      const id = String(req.params.id);
      const snap = await textsRef(id).get();
      res.json({
        texts: normalizeLegalTextsDoc(id, snap.exists ? snap.data() : undefined).texts,
        versions: await listVersions(id),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  /** One archived text, in full. */
  app.get("/admin/legal/texts/:id/versions/:key", async (req: Request, res: Response) => {
    try {
      ensureAdmin();
      const id = String(req.params.id);
      const key = String(req.params.key);
      if (!/^[A-Za-z0-9._-]{1,80}$/.test(key)) throw new HttpError(400, "Invalid version.");
      const snap = await textsRef(id).collection(LEGAL_TEXT_VERSIONS_SUBCOLLECTION).doc(key).get();
      if (!snap.exists) throw new HttpError(404, "Version not found.");
      res.json({ version: normalizeLegalTextVersion(key, snap.data()) });
    } catch (err) {
      handleError(res, err);
    }
  });

  /**
   * Save (paste) the text of one language. Body: `{ locale, body, format }`.
   * Archived under the document's CURRENT version — bump the version in the
   * document list first when the change is material.
   */
  app.put("/admin/legal/texts/:id", json, async (req: Request, res: Response) => {
    try {
      ensureAdmin();
      const id = String(req.params.id);
      const input = legalTextSaveSchema.parse(req.body);
      const body = input.body.trim();
      if (!body) throw new HttpError(400, "The text is empty — use “Remove text” to unpublish a language.");
      const link = await requireLink(id);
      const now = Date.now();

      const db = getFirestore();
      const ref = textsRef(id);
      const batch = db.batch();
      batch.set(
        ref,
        {
          linkId: id,
          texts: { [input.locale]: { body, format: input.format, version: link.version, updatedAt: now } },
          updatedAt: now,
        },
        { merge: true },
      );
      batch.set(
        ref.collection(LEGAL_TEXT_VERSIONS_SUBCOLLECTION).doc(legalTextVersionKey(link.version, input.locale)),
        {
          version: link.version,
          locale: input.locale,
          format: input.format,
          body,
          savedAt: now,
          label: link.label,
          effectiveDate: link.effectiveDate,
        },
      );
      await batch.commit();

      const config = await refreshLegalTextLocales();
      await revalidateLink(id);
      const snap = await ref.get();
      res.json({
        texts: normalizeLegalTextsDoc(id, snap.data()).texts,
        versions: await listVersions(id),
        config,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  /**
   * Remove one language's current text (unpublishes it). The archive is kept —
   * it is the record of what users were shown.
   */
  app.delete("/admin/legal/texts/:id/:locale", async (req: Request, res: Response) => {
    try {
      ensureAdmin();
      const id = String(req.params.id);
      const locale = String(req.params.locale);
      if (!isLegalTextLocale(locale)) throw new HttpError(400, "Unknown language.");
      const ref = textsRef(id);
      const snap = await ref.get();
      if (snap.exists) {
        await ref.update({ [`texts.${locale}`]: FieldValue.delete(), updatedAt: Date.now() });
      }
      const config = await refreshLegalTextLocales();
      await revalidateLink(id);
      const after = await ref.get();
      res.json({
        texts: normalizeLegalTextsDoc(id, after.exists ? after.data() : undefined).texts,
        versions: await listVersions(id),
        config,
      });
    } catch (err) {
      handleError(res, err);
    }
  });
}
