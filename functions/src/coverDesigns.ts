/**
 * Which cover design a book gets, so a reader's books do not all look alike.
 *
 * The catalogue and the pick are pure (`core/book/coverConcepts.ts`); this is
 * the reader's side of it: the designs their last books used, kept on their
 * user document, newest first. A book keeps the design its plan already has;
 * only a book without one gets a new pick, and that pick skips what the
 * reader's recent books used.
 */
import { getFirestore } from "firebase-admin/firestore";
import {
  pickCoverDesign,
  validCoverDesign,
  type CoverDesign,
} from "../../books-frontend/src/core/book/coverConcepts";
import { coverDesignOf } from "../../books-frontend/src/core/pipeline/screenplay";
import type { Project, ScreenplayDoc } from "../../books-frontend/src/core/types";
import { getCursor } from "../../books-frontend/src/core/versioning";

/** How many recent books' designs are remembered. */
const REMEMBERED = 8;

interface RememberedDesign extends CoverDesign {
  projectId: string;
}

function userRef(uid: string) {
  return getFirestore().doc(`users/${uid}`);
}

function validDesign(raw: unknown): RememberedDesign | null {
  const projectId = (raw as { projectId?: unknown } | null)?.projectId;
  const design = validCoverDesign(raw);
  return typeof projectId === "string" && design ? { projectId, ...design } : null;
}

async function rememberedDesigns(uid: string): Promise<RememberedDesign[]> {
  const snap = await userRef(uid).get();
  const list = snap.get("coverDesigns");
  return Array.isArray(list) ? list.map(validDesign).filter((d): d is RememberedDesign => d !== null) : [];
}

/** Record the design a book uses, newest first. Never throws: a lost record costs variety, not the book. */
export async function rememberCoverDesign(uid: string, projectId: string, raw: CoverDesign): Promise<void> {
  // A design can come from the reader's own book: only a known one is kept.
  const design = validCoverDesign(raw);
  if (!design) return;
  try {
    await getFirestore().runTransaction(async (tx) => {
      const ref = userRef(uid);
      const snap = await tx.get(ref);
      const list = snap.get("coverDesigns");
      const known = (Array.isArray(list) ? list : [])
        .map(validDesign)
        .filter((d): d is RememberedDesign => d !== null && d.projectId !== projectId);
      const next = [{ projectId, ...design }, ...known].slice(0, REMEMBERED);
      tx.set(ref, { coverDesigns: next }, { merge: true });
    });
  } catch (err) {
    console.warn(`[coverDesigns] could not remember a design: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * The design a plan for this book is written around: the one it already has,
 * else a fresh pick that avoids the reader's recent books (and is remembered).
 */
export async function coverDesignForPlan(
  uid: string,
  project: Project,
  previous?: ScreenplayDoc | null,
): Promise<CoverDesign> {
  const current = project.screenplay ? getCursor(project.screenplay).content : null;
  const kept = coverDesignOf(previous) ?? coverDesignOf(current);
  if (kept) return kept;
  let recent: RememberedDesign[] = [];
  try {
    recent = (await rememberedDesigns(uid)).filter((d) => d.projectId !== project.id);
  } catch (err) {
    console.warn(`[coverDesigns] recent designs unavailable: ${err instanceof Error ? err.message : String(err)}`);
  }
  const design = pickCoverDesign({ seed: project.id, ageRangeId: project.config.ageRangeId, recent });
  await rememberCoverDesign(uid, project.id, design);
  return design;
}
