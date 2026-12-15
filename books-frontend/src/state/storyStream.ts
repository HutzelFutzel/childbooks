import { create } from "zustand";
import type { PolishReason } from "../core/pipeline/storyDraft";
import type { PolishSummary, StoryStepEvent, StoryStepId } from "../core/pipeline/storySteps";

/** A step of the polish as the reader sees it: running, done, or skipped after a failure. */
export interface StreamStep {
  step: StoryStepId;
  state: "running" | "done" | "failed";
}

/** The polish steps the reader is shown, in the order they started (the idea and the writing are told elsewhere). */
const SHOWN_STEPS: ReadonlySet<StoryStepId> = new Set(["critique", "review", "lineEdit", "verse", "revision"]);

/**
 * The story as the guide is writing it, for the manuscript to show word by word.
 *
 * Its own store and never part of the book: the text is half a sentence most
 * of the time, and the book only takes the finished draft (`chatStudio`'s
 * `draftStory`). Saving every piece would write the book dozens of times a
 * second, and a reload in the middle would keep a story cut off mid-word.
 * Empty whenever nothing is being written.
 */
export interface StoryStream {
  /** The book and run the text belongs to: `storyRun.startedAt`. */
  projectId: string | null;
  startedAt: number | null;
  title: string;
  story: string;
  /** The first draft missed its rules and is being written once more. */
  polishing: boolean;
  /** Why, for the reader. */
  reason: PolishReason | null;
  /** The idea the story is being built on, in one sentence, while it is written. */
  idea: string;
  /** The first draft, shown dimmed until the second pass has its first words. */
  previous: string;
  /** Which pass `story` belongs to: 0 the first, 1 the polish. */
  pass: number;
  /** The polish steps so far, in the order they started. */
  steps: StreamStep[];
  /** What the writer is working on while it thinks, in one short line, in the reader's interface language. */
  thought: string;
  /**
   * The finished draft is in the book, and the page is still revealing it. A
   * model that thinks first sends its words in a few large pieces at the end;
   * swapping to the editable story the moment it lands would show them all at
   * once. The page ends the stream itself once the last word is shown.
   */
  settling: boolean;
}

const EMPTY: StoryStream = {
  projectId: null,
  startedAt: null,
  title: "",
  story: "",
  polishing: false,
  reason: null,
  idea: "",
  previous: "",
  pass: 0,
  steps: [],
  thought: "",
  settling: false,
};

export const useStoryStream = create<StoryStream>(() => EMPTY);

export function startStoryStream(projectId: string, startedAt: number): void {
  useStoryStream.setState({ ...EMPTY, projectId, startedAt });
  usePolishSummary.setState({ projectId: null, startedAt: null, summary: null });
}

/** The first draft is done but missed its rules: it stays, dimmed, while the second pass starts writing. */
export function polishStoryStream(startedAt: number, reason: PolishReason): void {
  const stream = useStoryStream.getState();
  if (stream.startedAt !== startedAt) return;
  // Two steps in a row (the editor reads, then the lines are polished) write
  // nothing in between: the draft on screen stays the one last written.
  useStoryStream.setState({ polishing: true, reason, previous: stream.story || stream.previous, story: "", pass: stream.pass + 1 });
}

/** The writer's newest line about what it is working on. */
export function thinkStoryStream(startedAt: number, headline: string): void {
  const stream = useStoryStream.getState();
  if (stream.startedAt !== startedAt || stream.thought === headline) return;
  useStoryStream.setState({ thought: headline });
}

/** A polish step started or ended. A step that runs again (a review after a rewrite) is shown running again. */
export function stepStoryStream(startedAt: number, event: Pick<StoryStepEvent, "step" | "state"> & { ok: boolean }): void {
  const stream = useStoryStream.getState();
  if (stream.startedAt !== startedAt || !SHOWN_STEPS.has(event.step)) return;
  const state: StreamStep["state"] = event.state === "start" ? "running" : event.ok ? "done" : "failed";
  const known = stream.steps.some((s) => s.step === event.step);
  const steps = known
    ? stream.steps.map((s) => (s.step === event.step ? { ...s, state } : s))
    : [...stream.steps, { step: event.step, state }];
  useStoryStream.setState({ steps });
}

/**
 * What the polish changed in the last story written, for the story's header
 * once the stream is over. Its own store: the stream empties when the story
 * lands, and the reader should still see what the editor did.
 */
export const usePolishSummary = create<{ projectId: string | null; startedAt: number | null; summary: PolishSummary | null }>(() => ({
  projectId: null,
  startedAt: null,
  summary: null,
}));

export function summaryStoryStream(startedAt: number, summary: PolishSummary): void {
  const stream = useStoryStream.getState();
  if (stream.startedAt !== startedAt) return;
  usePolishSummary.setState({ projectId: stream.projectId, startedAt, summary });
}

/** The idea the draft is built on, shown while it is written. */
export function ideaStoryStream(startedAt: number, idea: string): void {
  if (useStoryStream.getState().startedAt !== startedAt) return;
  useStoryStream.setState({ idea });
}

export function updateStoryStream(startedAt: number, patch: Partial<Pick<StoryStream, "title" | "story">>): void {
  const stream = useStoryStream.getState();
  if (stream.startedAt !== startedAt) return;
  // The polish writes its title again from the first letter: the title on
  // screen stays until the new one says something the old one does not.
  if (stream.pass > 0 && patch.title !== undefined && stream.title.startsWith(patch.title)) {
    const { title: _kept, ...rest } = patch;
    useStoryStream.setState(rest);
    return;
  }
  useStoryStream.setState(patch);
}

/**
 * The finished draft: the page reveals it to the end, then hands over to the
 * editable story. When the polish lost and the first draft is kept, the reader
 * has read it already: the stream ends at once and it simply comes back.
 * Whether the page is still revealing (and so ends the stream itself).
 */
export function settleStoryStream(startedAt: number, title: string, story: string): boolean {
  const stream = useStoryStream.getState();
  if (stream.startedAt !== startedAt) return false;
  if (stream.previous.trim() && story.trim() === stream.previous.trim()) {
    useStoryStream.setState(EMPTY);
    return false;
  }
  // After a polish, the page reveals only what it was streaming. A polish that
  // fixed lines without writing anything new, or a rewrite that was dropped for
  // the draft before it, is the story the reader already read with a few lines
  // changed: it comes back whole at once, never typed out again from the start.
  if (stream.pass > 0 && !continuesStreamed(stream.story, story)) {
    useStoryStream.setState(EMPTY);
    return false;
  }
  useStoryStream.setState({ title, story, polishing: false, previous: "", settling: true });
  return true;
}

/** Whether the finished text is the one being streamed (the last words may not have arrived yet). */
function continuesStreamed(streamed: string, story: string): boolean {
  const shown = streamed.replace(/\s+/g, " ").trim();
  if (!shown) return false;
  // The newest word on screen may still be half written.
  const whole = shown.replace(/\S*$/, "").trim();
  return story.replace(/\s+/g, " ").trim().startsWith(whole);
}

export function endStoryStream(startedAt: number): void {
  if (useStoryStream.getState().startedAt !== startedAt) return;
  useStoryStream.setState(EMPTY);
}

/** The stream of a book's draft (being written, or still being revealed), or null when it has none. */
export function useStoryStreamFor(projectId: string, startedAt: number | undefined): StoryStream | null {
  const stream = useStoryStream();
  return startedAt !== undefined && stream.projectId === projectId && stream.startedAt === startedAt ? stream : null;
}
