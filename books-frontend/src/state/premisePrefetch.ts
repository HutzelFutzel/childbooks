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

let held: Prefetched | null = null;
let pending: { projectId: string; signature: string } | null = null;

function signatureOf(project: Project): string {
  const brief = briefOf(project.config);
  return storyBriefSignature(brief, project.config.ageRangeId, project.config.readingModeId, project.config.contentLocale);
}

/** Pick the idea for this brief now, unless it is already picked or being picked. Never throws. */
export async function prefetchPremise(project: Project): Promise<void> {
  const brief = briefOf(project.config);
  if (!wantsPitchedPremise(brief) || !isBriefReady(brief)) return;
  const signature = signatureOf(project);
  const same = (entry: { projectId: string; signature: string } | null) =>
    entry?.projectId === project.id && entry.signature === signature;
  if (same(held) || same(pending)) return;
  const ask = { projectId: project.id, signature };
  pending = ask;
  try {
    const premise = await storyPremisePickRemote(project, brief);
    if (pending === ask) held = { ...ask, premise };
  } catch {
    // The draft pitches its own idea instead.
  } finally {
    if (pending === ask) pending = null;
  }
}

/** The idea picked for exactly this book and brief, once; undefined when there is none. */
export function takePrefetchedPremise(projectId: string, signature: string): StoryPremise | undefined {
  if (!held || held.projectId !== projectId || held.signature !== signature) return undefined;
  const premise = held.premise ?? undefined;
  held = null;
  return premise;
}
