"use client";

/**
 * The story's idea, picked in the background while the parent is still in the
 * chat, so the writer can start the moment they say go.
 *
 * When the brief is complete and the parent is reviewing it, the chat asks the
 * ideas route for the premise the draft would pitch and pick. The pick is kept
 * here, for that exact brief (its signature), never in the book: the parent
 * did not choose it, and the next answer can change what fits. The draft takes
 * it only when the brief is still the same, and only where a pitch would have
 * run (no idea card picked, no plot of the parent's own); otherwise it is
 * dropped and the draft pitches as before.
 */
import { briefOf, isBriefReady, storyBriefSignature, wantsPitchedPremise } from "../core/story/brief";
import type { Project, StoryPremise } from "../core/types";
import { storyPremisePickRemote } from "../platform/aiClient";

interface Prefetched {
  projectId: string;
  signature: string;
  premise: StoryPremise | null;
}

interface Pending {
  projectId: string;
  signature: string;
  abort: AbortController;
  done: Promise<void>;
}

let held: Prefetched | null = null;
let pending: Pending | null = null;

function signatureOf(project: Project): string {
  const brief = briefOf(project.config);
  return storyBriefSignature(brief, project.config.ageRangeId, project.config.readingModeId, project.config.contentLocale);
}

const sameAs = (entry: { projectId: string; signature: string } | null, projectId: string, signature: string) =>
  entry?.projectId === projectId && entry.signature === signature;

/**
 * Pick the idea for this brief now, unless it is already picked or being picked.
 * A pick still running for an older brief is cancelled: the brief moved on, and
 * its answer would only be thrown away. Never throws.
 */
export async function prefetchPremise(project: Project): Promise<void> {
  const brief = briefOf(project.config);
  if (!wantsPitchedPremise(brief) || !isBriefReady(brief)) {
    cancelPrefetchedPremise(project.id);
    return;
  }
  const signature = signatureOf(project);
  if (sameAs(held, project.id, signature) || sameAs(pending, project.id, signature)) return;
  pending?.abort.abort();
  const abort = new AbortController();
  let finish = () => {};
  const ask: Pending = { projectId: project.id, signature, abort, done: new Promise<void>((resolve) => (finish = resolve)) };
  pending = ask;
  try {
    const premise = await storyPremisePickRemote(project, brief, { signal: abort.signal });
    if (pending === ask) held = { projectId: ask.projectId, signature, premise };
  } catch {
    // The draft pitches its own idea instead.
  } finally {
    if (pending === ask) pending = null;
    finish();
  }
}

/**
 * Drop the background pick for this book: the parent picked an idea card or
 * wrote their own plot, so the draft will not pitch and the pick would be wasted.
 */
export function cancelPrefetchedPremise(projectId: string): void {
  if (pending?.projectId === projectId) {
    pending.abort.abort();
    pending = null;
  }
  if (held?.projectId === projectId) held = null;
}

/**
 * The idea picked for exactly this book and brief, once; undefined when there
 * is none. A pick for this brief that is still running is waited for (until
 * `signal` stops the draft): it is already paid for and further along than a
 * pitch the draft would start now.
 */
export async function takePrefetchedPremise(projectId: string, signature: string, signal?: AbortSignal): Promise<StoryPremise | undefined> {
  if (pending && sameAs(pending, projectId, signature)) {
    const running = pending.done;
    await new Promise<void>((resolve) => {
      if (signal?.aborted) return resolve();
      signal?.addEventListener("abort", () => resolve(), { once: true });
      void running.then(resolve);
    });
  }
  if (!held || !sameAs(held, projectId, signature)) return undefined;
  const premise = held.premise ?? undefined;
  held = null;
  return premise;
}
