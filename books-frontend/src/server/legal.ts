/**
 * Server-side reader for the legal documents config (`appConfig/legal`).
 *
 * Runs in the App Router (Node) using the isomorphic Firebase client SDK against
 * the public doc, mirroring `server/siteContent.ts`. Returns the normalized
 * config so the landing page (footer) renders the final links during SSR.
 */
import { doc, getDoc } from "firebase/firestore";
import { getFirebaseDb } from "../lib/firebase";
import {
  createDefaultLegalConfig,
  normalizeLegalConfig,
  type LegalConfig,
} from "../core/config/legal";
import {
  LEGAL_TEXTS_COLLECTION,
  normalizeLegalTextsDoc,
  type LegalTextsDoc,
} from "../core/config/legalTexts";
import { cachedServerRead } from "./cachedRead";

export const getLegalConfig = cachedServerRead("appConfig/legal", async (): Promise<LegalConfig> => {
  try {
    const snap = await getDoc(doc(getFirebaseDb(), "appConfig", "legal"));
    return normalizeLegalConfig(snap.exists() ? snap.data() : undefined);
  } catch {
    return createDefaultLegalConfig();
  }
});

const textReaders = new Map<string, () => Promise<LegalTextsDoc>>();

/**
 * The pasted texts of one hosted legal document (`legalTexts/{linkId}`), all
 * languages. Cached like the other server reads; the backend's on-demand
 * revalidation clears it after a save.
 */
export function getLegalTexts(linkId: string): Promise<LegalTextsDoc> {
  let reader = textReaders.get(linkId);
  if (!reader) {
    reader = cachedServerRead(`${LEGAL_TEXTS_COLLECTION}/${linkId}`, async () => {
      try {
        const snap = await getDoc(doc(getFirebaseDb(), LEGAL_TEXTS_COLLECTION, linkId));
        return normalizeLegalTextsDoc(linkId, snap.exists() ? snap.data() : undefined);
      } catch {
        return normalizeLegalTextsDoc(linkId, undefined);
      }
    });
    textReaders.set(linkId, reader);
  }
  return reader();
}
