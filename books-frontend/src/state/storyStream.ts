import { create } from "zustand";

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
}

const EMPTY: StoryStream = { projectId: null, startedAt: null, title: "", story: "", polishing: false };

export const useStoryStream = create<StoryStream>(() => EMPTY);

export function startStoryStream(projectId: string, startedAt: number): void {
  useStoryStream.setState({ ...EMPTY, projectId, startedAt });
}

export function updateStoryStream(startedAt: number, patch: Partial<Pick<StoryStream, "title" | "story" | "polishing">>): void {
  if (useStoryStream.getState().startedAt !== startedAt) return;
  useStoryStream.setState(patch);
}

export function endStoryStream(startedAt: number): void {
  if (useStoryStream.getState().startedAt !== startedAt) return;
  useStoryStream.setState(EMPTY);
}

/** The stream of a book's running draft, or null when that book has none on the way. */
export function useStoryStreamFor(projectId: string, startedAt: number | undefined): StoryStream | null {
  const stream = useStoryStream();
  return startedAt !== undefined && stream.projectId === projectId && stream.startedAt === startedAt ? stream : null;
}
