import { create } from "zustand";
import type { PolishReason } from "../core/pipeline/storyDraft";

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
  settling: false,
};

export const useStoryStream = create<StoryStream>(() => EMPTY);

export function startStoryStream(projectId: string, startedAt: number): void {
  useStoryStream.setState({ ...EMPTY, projectId, startedAt });
}

/** The first draft is done but missed its rules: it stays, dimmed, while the second pass starts writing. */
export function polishStoryStream(startedAt: number, reason: PolishReason): void {
  const stream = useStoryStream.getState();
  if (stream.startedAt !== startedAt) return;
  // Two steps in a row (the editor reads, then the lines are polished) write
  // nothing in between: the draft on screen stays the one last written.
  useStoryStream.setState({ polishing: true, reason, previous: stream.story || stream.previous, story: "", pass: stream.pass + 1 });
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
  useStoryStream.setState({ title, story, polishing: false, previous: "", settling: true });
  return true;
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
