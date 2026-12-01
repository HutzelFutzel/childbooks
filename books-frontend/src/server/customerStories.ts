/**
 * Server-side reader for the PUBLISHED customer stories
 * (`appConfig/customerStories`, a projection the admin backend derives on save).
 *
 * Mirrors `server/siteContent.ts`: runs in the App Router, reads the world-
 * readable doc, and falls back to "no stories" on any failure — in which case
 * the landing page simply omits the section.
 */
import { doc, getDoc } from "firebase/firestore";
import { getFirebaseDb } from "../lib/firebase";
import {
  createDefaultPublicCustomerStories,
  createDefaultPublicStoryTranslations,
  normalizePublicCustomerStories,
  normalizePublicStoryTranslations,
  type PublicCustomerStories,
  type PublicStoryTranslations,
} from "../core/config/customerStories";
import { cachedServerRead } from "./cachedRead";

export const getCustomerStories = cachedServerRead(
  "appConfig/customerStories",
  async (): Promise<PublicCustomerStories> => {
    try {
      const snap = await getDoc(doc(getFirebaseDb(), "appConfig", "customerStories"));
      return normalizePublicCustomerStories(snap.exists() ? snap.data() : undefined);
    } catch {
      return createDefaultPublicCustomerStories();
    }
  },
);

const translationReaders = new Map<string, () => Promise<PublicStoryTranslations>>();

/**
 * The ready translations of the published stories for one site language
 * (`appConfig/customerStoryTranslations_{locale}`, derived by the backend).
 * One cached reader per locale; any failure means "no translations", and the
 * page then shows the originals.
 */
export function getStoryTranslations(locale: string): Promise<PublicStoryTranslations> {
  let read = translationReaders.get(locale);
  if (!read) {
    read = cachedServerRead(`appConfig/customerStoryTranslations_${locale}`, async () => {
      try {
        const snap = await getDoc(doc(getFirebaseDb(), "appConfig", `customerStoryTranslations_${locale}`));
        return normalizePublicStoryTranslations(snap.exists() ? snap.data() : undefined, locale);
      } catch {
        return createDefaultPublicStoryTranslations(locale);
      }
    });
    translationReaders.set(locale, read);
  }
  return read();
}
