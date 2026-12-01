/**
 * Where the customer stories live, and how to read them.
 *
 * Split out of `customerStories.ts` so the translation module (which the save
 * path calls into) can read the stories without importing the save path back.
 *
 *   - PRIVATE `adminSettings/customerStories` — every story incl. drafts, the
 *     consent flag and the internal source note. Rules deny clients.
 *   - PUBLIC  `appConfig/customerStories` — published stories only, reduced to
 *     the fields the landing page renders. Re-derived on every save.
 */
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import {
  createDefaultCustomerStoriesConfig,
  normalizeCustomerStoriesConfig,
  type CustomerStoriesConfig,
} from "../../books-frontend/src/core/config/customerStories";

export const CUSTOMER_STORIES_PRIVATE_DOC = "adminSettings/customerStories";
export const CUSTOMER_STORIES_PUBLIC_DOC = "appConfig/customerStories";

/** The full admin record (always fresh: this is an admin-only, low-traffic read). */
export async function getCustomerStoriesConfig(): Promise<CustomerStoriesConfig> {
  ensureAdmin();
  try {
    const snap = await getFirestore().doc(CUSTOMER_STORIES_PRIVATE_DOC).get();
    return snap.exists ? normalizeCustomerStoriesConfig(snap.data()) : createDefaultCustomerStoriesConfig();
  } catch {
    return createDefaultCustomerStoriesConfig();
  }
}

/**
 * Same read, but a Firestore failure is an error instead of "no stories". Workers
 * use this: mistaking an outage for an empty list would make them drop work.
 */
export async function readCustomerStoriesConfigStrict(): Promise<CustomerStoriesConfig> {
  ensureAdmin();
  const snap = await getFirestore().doc(CUSTOMER_STORIES_PRIVATE_DOC).get();
  return snap.exists ? normalizeCustomerStoriesConfig(snap.data()) : createDefaultCustomerStoriesConfig();
}
