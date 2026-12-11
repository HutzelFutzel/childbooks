"use client";

/**
 * The story card's idea tiles: three premises pitched for the brief as it
 * stands, and the one the parent picked.
 *
 * The pitched list is not part of the book: it lives here for the open book
 * only, and losing it costs one more tap on "Other ideas". The pick is part of
 * the book (`config.storyBrief.premise`), so the draft is built on it and a
 * reopened card still shows it.
 */
import { create } from "zustand";
import { briefOf, storyBriefSignature } from "../core/story/brief";
import type { Project, StoryPremise } from "../core/types";
import { storyPremisesRemote } from "../platform/aiClient";
import { cancelPrefetchedPremise } from "./premisePrefetch";
import { useProjectsStore } from "./projectsStore";

export type StoryPremisesStatus = "idle" | "loading" | "ready" | "error";

interface StoryPremisesState {
  /** The book the list below was pitched for. */
  projectId: string | null;
  /** The brief the list was pitched for (`ideasSignature`): a different one makes it stale. */
  signature: string | null;
  status: StoryPremisesStatus;
  premises: StoryPremise[];
  /** Pitch three new ideas for this book (replaces the list on screen). */
  load: (project: Project) => Promise<void>;
  /** Build the story on this idea, or on none. */
  pick: (premise: StoryPremise | null) => Promise<void>;
}

/** The brief as the ideas see it: a picked idea is not part of what they were pitched for. */
export function ideasSignature(project: Project): string {
  const { ageRangeId, readingModeId, contentLocale } = project.config;
  return storyBriefSignature({ ...briefOf(project.config), premise: undefined }, ageRangeId, readingModeId, contentLocale);
}

/** Only the newest request may fill the list. */
let request = 0;

export const useStoryPremises = create<StoryPremisesState>((set, get) => ({
  projectId: null,
  signature: null,
  status: "idle",
  premises: [],

  load: async (project) => {
    const id = ++request;
    const keep = get().projectId === project.id ? get().premises : [];
    set({ projectId: project.id, signature: ideasSignature(project), status: "loading", premises: keep });
    // The pitch ignores a premise already picked: it should offer something new.
    const brief = { ...briefOf(project.config), premise: undefined };
    try {
      const premises = await storyPremisesRemote(project, brief);
      if (id !== request) return;
      set(premises.length > 0 ? { status: "ready", premises } : { status: "error", premises: keep });
    } catch {
      if (id !== request) return;
      set({ status: "error", premises: keep });
    }
  },

  pick: async (premise) => {
    // With a card picked the draft builds on it: a background pick would be wasted.
    const current = useProjectsStore.getState().current();
    if (premise && current) cancelPrefetchedPremise(current.id);
    await useProjectsStore.getState().patchCurrent((project) => {
      const brief = briefOf(project.config);
      const next = { ...brief };
      if (premise) next.premise = premise;
      else delete next.premise;
      return { ...project, config: { ...project.config, storyBrief: next } };
    });
  },
}));
