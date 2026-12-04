"use client";

/**
 * Questions the reader put off with "Later", per book, for this visit.
 *
 * Not part of the book and not kept across a reload: putting a question off is
 * a "not now", and a fresh visit is a fair moment to ask again. When it comes
 * back by itself is decided in `core/guide/questionFocus.ts` (`stillPutOff`).
 */
import { create } from "zustand";

interface QuestionLater {
  /** Book id → card id (`cardId`) → when it was put off. */
  byBook: Record<string, Record<string, number>>;
  putOff: (bookId: string, cardId: string, at?: number) => void;
  /** The question came on screen again, or was answered: it is no longer put off. */
  release: (bookId: string, cardId: string) => void;
}

export const useQuestionLater = create<QuestionLater>((set) => ({
  byBook: {},
  putOff: (bookId, cardId, at = Date.now()) =>
    set((state) => ({
      byBook: { ...state.byBook, [bookId]: { ...state.byBook[bookId], [cardId]: at } },
    })),
  release: (bookId, cardId) =>
    set((state) => {
      const book = state.byBook[bookId];
      if (!book || !(cardId in book)) return state;
      const { [cardId]: _gone, ...rest } = book;
      return { byBook: { ...state.byBook, [bookId]: rest } };
    }),
}));

const NONE: Record<string, number> = {};

/** The questions put off on this book. */
export function usePutOff(bookId: string): Record<string, number> {
  return useQuestionLater((state) => state.byBook[bookId] ?? NONE);
}
