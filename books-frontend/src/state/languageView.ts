"use client";

/**
 * How the studio shows a book's languages right now: all of them or one
 * (the editor's filter), and which languages show "what it says". A view
 * choice only, never saved with the book.
 */
import { create } from "zustand";
import type { BookLanguageId } from "../core/config/bookLanguages";

interface LanguageViewState {
  /** Per book: "all", or the one language shown. */
  show: Record<string, "all" | BookLanguageId>;
  /** Per book: the languages whose "what it says" is shown under their lines. */
  explained: Record<string, BookLanguageId[]>;
  setShow: (projectId: string, show: "all" | BookLanguageId) => void;
  setExplained: (projectId: string, lang: BookLanguageId, on: boolean) => void;
}

export const useLanguageView = create<LanguageViewState>((set) => ({
  show: {},
  explained: {},
  setShow: (projectId, show) => set((state) => ({ show: { ...state.show, [projectId]: show } })),
  setExplained: (projectId, lang, on) =>
    set((state) => {
      const now = state.explained[projectId] ?? [];
      const next = on ? [...new Set([...now, lang])] : now.filter((one) => one !== lang);
      return { explained: { ...state.explained, [projectId]: next } };
    }),
}));
