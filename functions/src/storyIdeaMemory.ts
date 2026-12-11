/**
 * The story ideas a family was pitched lately (`core/story/ideaMemory.ts`),
 * kept on the profile at `users/{uid}.storyIdeas`. Only this backend writes it
 * (the Firestore rules keep it read-only to the client); living on the profile
 * doc, it is in the data export and erased with it.
 *
 * Both sides are best effort: a failed read pitches as if the family were new,
 * a failed write forgets one round. Neither may hold up a story.
 */
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import {
  cleanIdeaMemory,
  rememberIdeas,
  type StoryIdeaMemory,
} from "../../books-frontend/src/core/story/ideaMemory";

export async function readIdeaMemory(uid: string | undefined): Promise<StoryIdeaMemory | null> {
  if (!uid) return null;
  try {
    ensureAdmin();
    const snap = await getFirestore().doc(`users/${uid}`).get();
    return cleanIdeaMemory(snap.get("storyIdeas"));
  } catch (err) {
    console.warn("[storyIdeas] read failed", err);
    return null;
  }
}

/** Add these ideas to the family's memory, newest first. */
export async function rememberStoryIdeas(
  uid: string | undefined,
  ideas: readonly { angle?: string; title?: string }[],
): Promise<void> {
  if (!uid || ideas.length === 0) return;
  try {
    ensureAdmin();
    const ref = getFirestore().doc(`users/${uid}`);
    await getFirestore().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const next = rememberIdeas(cleanIdeaMemory(snap.get("storyIdeas")), ideas, Date.now());
      tx.set(ref, { storyIdeas: next }, { merge: true });
    });
  } catch (err) {
    console.warn("[storyIdeas] write failed", err);
  }
}
