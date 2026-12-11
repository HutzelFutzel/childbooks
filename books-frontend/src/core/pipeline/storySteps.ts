/**
 * The steps of writing one story and what the polish changed: shared by the
 * pipeline, the server's stream, the studio's progress strip and the admin's
 * story pipeline view. No dependencies, so the browser can load it cheaply.
 */

/** The steps of writing one story, in the order they can happen. */
export const STORY_STEP_IDS = ["premise", "write", "repair", "critique", "review", "lineEdit", "verse", "revision"] as const;
export type StoryStepId = (typeof STORY_STEP_IDS)[number];

/** A step starting, or ending (`ok` false when it failed and the story went on without it). */
export interface StoryStepEvent {
  step: StoryStepId;
  state: "start" | "end";
  ok?: boolean;
}

/** What the polish changed in the draft, counted after every check. */
export interface PolishSummary {
  editorFixes: number;
  reviewFixes: number;
  verseFixes: number;
  lineEdits: number;
  /** The editor sent the draft back and the rewrite was kept. */
  revised: boolean;
}

export function emptyPolishSummary(): PolishSummary {
  return { editorFixes: 0, reviewFixes: 0, verseFixes: 0, lineEdits: 0, revised: false };
}

