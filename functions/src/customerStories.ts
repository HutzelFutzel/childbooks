/**
 * Server-side access to the admin-managed **customer stories**.
 *
 * Two documents (see `core/config/customerStories.ts` for the why, and
 * `customerStoriesStore.ts` for the paths and readers):
 *   - PRIVATE `adminSettings/customerStories` — every story incl. drafts, the
 *     consent flag and the internal source note. Rules deny clients.
 *   - PUBLIC  `appConfig/customerStories` — published stories only, reduced to
 *     the fields the landing page renders. Re-derived on every save.
 *
 * Saving also keeps the TRANSLATIONS honest (see `storyTranslations.ts`): the
 * public translation docs are rebuilt so an edited, unpublished or deleted story
 * loses its translations in the same save, and missing ones are queued.
 */
import { getFirestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { ensureAdmin } from "./storage";
import {
  customerStoriesSchema,
  normalizeCustomerStoriesConfig,
  toPublicCustomerStories,
  type CustomerStoriesConfig,
} from "../../books-frontend/src/core/config/customerStories";
import {
  CUSTOMER_STORIES_PRIVATE_DOC,
  CUSTOMER_STORIES_PUBLIC_DOC,
  getCustomerStoriesConfig,
} from "./customerStoriesStore";
import { enqueueMissingTranslations, reconcileStoryTranslations } from "./storyTranslations";
import { triggerRevalidate } from "./blog";

export { getCustomerStoriesConfig };

/** Deep-strip `undefined` (Firestore rejects it) without changing array shape. */
function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Replace the whole list (validated + normalised: the publish rule is enforced
 * here, so a story without recorded consent can never reach the public doc).
 * `uid` is the saving admin: translation costs are booked against that account.
 */
export async function saveCustomerStoriesConfig(input: unknown, uid?: string): Promise<CustomerStoriesConfig> {
  const parsed = customerStoriesSchema.parse(input);
  const next = normalizeCustomerStoriesConfig({
    stories: parsed.stories,
    updatedAt: Date.now(),
    ...(uid ? { updatedBy: uid } : {}),
  });
  ensureAdmin();
  const db = getFirestore();
  await db.doc(CUSTOMER_STORIES_PRIVATE_DOC).set(clean(next) as unknown as Record<string, unknown>, { merge: false });
  await db
    .doc(CUSTOMER_STORIES_PUBLIC_DOC)
    .set(clean(toPublicCustomerStories(next)) as unknown as Record<string, unknown>, { merge: false });

  // The stories are saved; translation housekeeping must never fail the save.
  // Anything it misses here is picked up by the 6-hourly sweep.
  try {
    await reconcileStoryTranslations(next);
    await enqueueMissingTranslations(next);
  } catch (err) {
    logger.error("[story-translations] post-save housekeeping failed", { err: String(err) });
  }
  // Show the edit now instead of at the next 60s tick (no-op unless the frontend is wired up).
  await triggerRevalidate(["/"]);
  return next;
}
