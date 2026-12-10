/**
 * The keys every page editor answers to, for Edit mode: undo and redo, delete, duplicate,
 * copy, cut and paste the selected text, bubble or picture, nudge it with the arrows (Shift
 * for a bigger step), Escape to let go of it, T to add text, and the arrows or Page Up/Down
 * to turn the spread when nothing is selected, and ? to list them all (ShortcutsSheet).
 * Typing in a field is never taken over.
 */
import { useEffect, useRef } from "react";
import type { Selection } from "./StudioContext";

export interface EditorKeys {
  selection: Selection;
  undo: () => void;
  redo: () => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  copySelection: () => void;
  cutSelection: () => void;
  pasteSelection: () => void;
  nudgeSelected: (dx: number, dy: number) => void;
  /** Let go of the selected element: the page stays chosen. */
  release: () => void;
  addText: () => void;
  /** Turn to the previous (-1) or next (1) spread. */
  turn: (dir: -1 | 1) => void;
  /** Show every shortcut ("?"). */
  help: () => void;
}

/** A small step and a big one, as fractions of the page. */
const NUDGE = 0.005;
const NUDGE_BIG = 0.04;

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function useEditorShortcuts(keys: EditorKeys): void {
  const ref = useRef(keys);
  ref.current = keys;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || typing(event.target) || typing(document.activeElement)) return;
      // A dialog or a menu that is open keeps its own keys.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const k = ref.current;
      const element = k.selection.kind === "box" || k.selection.kind === "shape" || k.selection.kind === "image";
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const take = (run: () => void) => {
        event.preventDefault();
        event.stopPropagation();
        run();
      };

      if (mod && key === "z") return take(event.shiftKey ? k.redo : k.undo);
      if (mod && key === "y") return take(k.redo);
      if (mod && key === "v") return take(k.pasteSelection);
      if (element && mod && key === "d") return take(k.duplicateSelected);
      if (element && mod && key === "c") return take(k.copySelection);
      if (element && mod && key === "x") return take(k.cutSelection);
      if (mod || event.altKey) return;

      if (event.key === "?") return take(k.help);
      if (element && (key === "delete" || key === "backspace")) return take(k.deleteSelected);
      if (element && key === "escape") return take(k.release);
      if (key === "t") return take(k.addText);

      const step = event.shiftKey ? NUDGE_BIG : NUDGE;
      if (element) {
        if (key === "arrowleft") return take(() => k.nudgeSelected(-step, 0));
        if (key === "arrowright") return take(() => k.nudgeSelected(step, 0));
        if (key === "arrowup") return take(() => k.nudgeSelected(0, -step));
        if (key === "arrowdown") return take(() => k.nudgeSelected(0, step));
        return;
      }
      // Arrow keys on a focused control (tabs, the page strip) are that control's.
      const focused = document.activeElement;
      const onControl = focused instanceof HTMLElement && focused !== document.body && focused.closest("[role=tablist],[role=radiogroup],[role=listbox],[role=menu]");
      if (onControl && key.startsWith("arrow")) return;
      if (key === "pageup" || key === "arrowleft") return take(() => k.turn(-1));
      if (key === "pagedown" || key === "arrowright") return take(() => k.turn(1));
    };
    // Captured, so Escape lets go of the element before it can leave Edit mode.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
}
