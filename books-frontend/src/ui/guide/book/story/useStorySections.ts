"use client";

/**
 * The story's sections as the editor holds them while the reader types.
 *
 * The saved story is one text with `### Title` lines; the editor works on the
 * parsed sections and writes the serialized text back on every change. Text
 * that arrives from elsewhere (the guide writing, a translation, undo/redo, an
 * accepted review) replaces the sections; legacy "Beat" headings are migrated
 * to "Section" once.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { parseStoryBeats, serializeStoryBeats, type StoryBeatItem } from "../../../../core/story/beats";
import { storyMarkFromSelection, type StoryMark } from "../../../../core/story/storyMark";
import type { StoryHistoryOptions } from "../../../studio/story/storyUndo";

function uid(): string {
  return `b_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

/** Where the caret should land after a structural change. */
export interface SectionFocus {
  index: number;
  caret?: "start" | "end";
  /** Flash the section so the reader sees where it went. */
  flash?: boolean;
}

export function useStorySections({
  storyText,
  onChange,
  readOnly,
  onMark,
}: {
  storyText: string;
  onChange: (text: string, options?: StoryHistoryOptions) => void;
  /** The words belong to a run (writing, translating) or a review right now. */
  readOnly: boolean;
  onMark?: (mark: StoryMark | null) => void;
}) {
  const [sections, setSections] = useState<StoryBeatItem[]>(() => parseStoryBeats(storyText));
  const [focus, setFocus] = useState<SectionFocus | null>(null);
  const lastSerialized = useRef(storyText);

  // Text from elsewhere replaces the sections; an old format is written back normalized.
  useEffect(() => {
    const parsed = parseStoryBeats(storyText);
    const normalized = serializeStoryBeats(parsed);
    if (storyText !== lastSerialized.current) {
      lastSerialized.current = normalized;
      setSections(parsed);
      if (normalized !== storyText && storyText.length > 0) onChange(normalized);
    } else if (normalized !== storyText && storyText.length > 0) {
      lastSerialized.current = normalized;
      setSections(parsed);
      onChange(normalized);
    }
  }, [storyText, onChange]);

  const commit = useCallback(
    (next: StoryBeatItem[], options?: StoryHistoryOptions) => {
      // While the story is written, translated or reviewed its words are not the reader's to change:
      // an edit now would keep the result from landing.
      if (readOnly) return;
      setSections(next);
      const serialized = serializeStoryBeats(next);
      lastSerialized.current = serialized;
      // Any edit changes the text a mark was taken from.
      onMark?.(null);
      onChange(serialized, options);
    },
    [readOnly, onChange, onMark],
  );

  const rename = (index: number, title: string) =>
    commit(
      sections.map((s, i) => (i === index ? { ...s, title } : s)),
      { coalesce: `beat-title:${sections[index]?.id ?? index}` },
    );

  const setText = (index: number, text: string) =>
    commit(
      sections.map((s, i) => (i === index ? { ...s, text } : s)),
      { coalesce: `beat-text:${sections[index]?.id ?? index}` },
    );

  const add = (at: number = sections.length) => {
    const next = [...sections];
    next.splice(at, 0, { id: uid(), title: "", text: "" });
    commit(next);
    setFocus({ index: at, caret: "start", flash: true });
  };

  const split = (index: number, position?: number) => {
    const target = sections[index];
    if (!target) return;
    const pos = position != null ? Math.max(0, Math.min(position, target.text.length)) : Math.floor(target.text.length / 2);
    const next = [...sections];
    next.splice(
      index,
      1,
      { ...target, text: target.text.slice(0, pos).trimEnd() },
      { id: uid(), title: "", text: target.text.slice(pos).trimStart() },
    );
    commit(next);
    setFocus({ index: index + 1, caret: "start", flash: true });
  };

  const merge = (index: number) => {
    const current = sections[index];
    const following = sections[index + 1];
    if (!current || !following) return;
    const a = current.text.trim();
    const b = following.text.trim();
    const next = [...sections];
    next.splice(index, 2, {
      ...current,
      title: current.title.trim() || following.title.trim(),
      text: a && b ? `${a}\n\n${b}` : a || b,
    });
    commit(next);
    setFocus({ index, caret: "end", flash: true });
  };

  /**
   * Only a section without words can go: words are never removed by a structure
   * button. Its title alone does not count (saved sections always carry one).
   */
  const remove = (index: number) => {
    const target = sections[index];
    if (!target || target.text.trim()) return;
    if (sections.length <= 1) {
      commit([{ id: uid(), title: "", text: "" }]);
      return;
    }
    commit(sections.filter((_, i) => i !== index));
    setFocus({ index: Math.max(0, index - 1), caret: "end" });
  };

  /** The reader selected text inside a section: a passage worth marking, or nothing. */
  const select = (index: number, start: number, end: number) => {
    if (!onMark) return;
    if (readOnly || end <= start) {
      onMark(null);
      return;
    }
    onMark(storyMarkFromSelection({ beats: sections, beatIndex: index, selectionStart: start, selectionEnd: end, storyText }));
  };

  return { sections, rename, setText, add, split, merge, remove, select, focus, clearFocus: () => setFocus(null) };
}

export type StorySections = ReturnType<typeof useStorySections>;

/** Whether a section is empty enough to be removed by its menu. */
export function isRemovable(section: StoryBeatItem, total: number): boolean {
  if (section.text.trim()) return false;
  return total > 1;
}
