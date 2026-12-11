"use client";

/**
 * Every key Edit mode answers to, in one sheet (see useEditorShortcuts). Opens with "?" and from
 * the canvas menu (…), as in other editors; the same keys are also written next to their
 * entries in the right-click menu, the Add menu and the undo/redo tooltips.
 */
import { Keyboard } from "lucide-react";
import { Modal } from "../components/Modal";

export const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

const GROUPS: { title: string; rows: { label: string; keys: string[][] }[] }[] = [
  {
    title: "Anywhere",
    rows: [
      { label: "Undo", keys: [[MOD, "Z"]] },
      { label: "Redo", keys: [[MOD, "Shift", "Z"], [MOD, "Y"]] },
      { label: "Add text", keys: [["T"]] },
      { label: "Paste", keys: [[MOD, "V"]] },
      { label: "Previous or next spread", keys: [["←"], ["→"]] },
      { label: "Show these shortcuts", keys: [["?"]] },
    ],
  },
  {
    title: "With something selected",
    rows: [
      { label: "Delete", keys: [["Delete"], ["⌫"]] },
      { label: "Duplicate", keys: [[MOD, "D"]] },
      { label: "Copy", keys: [[MOD, "C"]] },
      { label: "Cut", keys: [[MOD, "X"]] },
      { label: "Move a little", keys: [["←", "↑", "→", "↓"]] },
      { label: "Move more", keys: [["Shift", "Arrow"]] },
      { label: "Deselect", keys: [["Esc"]] },
    ],
  },
  {
    title: "More",
    rows: [
      { label: "More options for what's under the pointer", keys: [["Right-click"]] },
      { label: "Back to Preview (nothing selected)", keys: [["Esc"]] },
    ],
  },
];

function Keys({ combo }: { combo: string[] }) {
  return (
    <span className="inline-flex items-center gap-1">
      {combo.map((key) => (
        <kbd
          key={key}
          className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-white px-1.5 font-sans text-xs font-medium text-ink-700 shadow-[0_1px_0_rgba(20,22,58,0.12)] ring-1 ring-ink-900/10"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}

export function ShortcutsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" icon={<Keyboard className="size-4" />} size="max-w-xl">
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {GROUPS.map((group) => (
          <section key={group.title} className={group.title === "More" ? "sm:col-span-2" : undefined}>
            <h3 className="text-xs font-medium text-ink-500">{group.title}</h3>
            <ul className="mt-2 space-y-2">
              {group.rows.map((row) => (
                <li key={row.label} className="flex items-center justify-between gap-3 text-sm text-ink-700">
                  <span className="min-w-0">{row.label}</span>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-ink-400">
                    {row.keys.map((combo, i) => (
                      <span key={i} className="inline-flex items-center gap-1.5">
                        {i > 0 && "or"}
                        <Keys combo={combo} />
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
