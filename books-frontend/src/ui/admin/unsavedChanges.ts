"use client";

/**
 * Unsaved-changes registry for the admin.
 *
 * Every editor that keeps a draft calls `useUnsavedChanges(dirty, { save })`.
 * The shell then:
 *  - asks before an in-app link, the command palette or a cross-link leaves
 *    the page while anything is dirty (`guardedNavigate`, `AdminNavigationGuard`),
 *  - asks the browser to warn on reload / tab close (`beforeunload`),
 *  - lets ⌘S / Ctrl+S save the page's draft when exactly one editor offers a save.
 */
import { useEffect, useId, useRef } from "react";
import { create } from "zustand";
import { adminConfirm } from "./ConfirmDialog";
import { useReadOnly } from "../components/ReadOnlyContext";

interface Entry {
  label?: string;
  save?: () => unknown;
}

interface UnsavedStore {
  entries: Record<string, Entry>;
  set: (id: string, entry: Entry | null) => void;
}

export const useUnsavedStore = create<UnsavedStore>((set) => ({
  entries: {},
  set: (id, entry) =>
    set((s) => {
      if (entry === null) {
        if (!(id in s.entries)) return s;
        const next = { ...s.entries };
        delete next[id];
        return { entries: next };
      }
      return { entries: { ...s.entries, [id]: entry } };
    }),
}));

export function hasUnsavedChanges(): boolean {
  return Object.keys(useUnsavedStore.getState().entries).length > 0;
}

/** Forget every registered draft (after the admin chose to discard them by leaving). */
export function clearUnsavedChanges(): void {
  useUnsavedStore.setState({ entries: {} });
}

/** Register this component's draft as unsaved while `dirty` is true. */
export function useUnsavedChanges(
  dirty: boolean,
  options?: { label?: string; save?: () => unknown },
): void {
  const id = useId();
  const readOnly = useReadOnly();
  const saveRef = useRef(options?.save);
  saveRef.current = options?.save;
  const busyRef = useRef(false);
  // A read-only admin can't save, so ⌘S offers nothing to them.
  const hasSave = Boolean(options?.save) && !readOnly;
  const label = options?.label;
  useEffect(() => {
    const store = useUnsavedStore.getState();
    if (!dirty) {
      store.set(id, null);
      return;
    }
    store.set(id, {
      label,
      save: hasSave
        ? async () => {
            // Holding ⌘S, or pressing it twice, must not start a second save.
            if (busyRef.current) return;
            busyRef.current = true;
            try {
              await saveRef.current?.();
            } finally {
              busyRef.current = false;
            }
          }
        : undefined,
    });
    return () => useUnsavedStore.getState().set(id, null);
  }, [dirty, hasSave, id, label]);
}

/**
 * Resolve `true` when it is fine to leave the current page: nothing is dirty,
 * or the admin confirmed they want to drop their changes.
 */
export async function confirmLeave(): Promise<boolean> {
  const entries = Object.values(useUnsavedStore.getState().entries);
  if (entries.length === 0) return true;
  const labels = entries.map((e) => e.label).filter(Boolean);
  const ok = await adminConfirm({
    title: "Leave without saving?",
    message:
      labels.length > 0
        ? `You have unsaved changes in ${labels.join(", ")}. They will be lost if you leave this page.`
        : "You have unsaved changes on this page. They will be lost if you leave.",
    confirmLabel: "Leave and discard",
    cancelLabel: "Stay on page",
    danger: true,
  });
  if (ok) clearUnsavedChanges();
  return ok;
}

/** The single save action ⌘S should run, when exactly one dirty editor offers one. */
export function singleSaveAction(): (() => unknown) | null {
  const saves = Object.values(useUnsavedStore.getState().entries)
    .map((e) => e.save)
    .filter((s): s is () => unknown => Boolean(s));
  return saves.length === 1 ? saves[0]! : null;
}
