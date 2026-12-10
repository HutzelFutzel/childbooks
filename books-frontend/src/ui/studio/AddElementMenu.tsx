"use client";

/**
 * "Add" in Edit mode's tools pill: words, a speech bubble or a shape, put in the middle of the
 * page in front of you and selected, ready to drag, type in or restyle. The menu is the
 * familiar insert menu of any page editor; everything in it was already on the page's
 * own toolbars once something is selected.
 */
import { ArrowRight, Circle, Cloud, Heart, MessageCircle, MessageSquare, Plus, Square, Star, Triangle, Type } from "lucide-react";
import type { ShapeKind } from "../../core/design";
import { Popover } from "../components/Popover";
import { cn } from "../lib/cn";
import { useStudio } from "./StudioContext";

const BUBBLES: { kind: ShapeKind; label: string; icon: typeof Type }[] = [
  { kind: "bubble-round", label: "Speech bubble", icon: MessageCircle },
  { kind: "bubble-rect", label: "Box bubble", icon: MessageSquare },
  { kind: "bubble-thought", label: "Thought bubble", icon: Cloud },
];

const SHAPES: { kind: ShapeKind; label: string; icon: typeof Type }[] = [
  { kind: "rounded-rect", label: "Rectangle", icon: Square },
  { kind: "circle", label: "Circle", icon: Circle },
  { kind: "triangle", label: "Triangle", icon: Triangle },
  { kind: "star", label: "Star", icon: Star },
  { kind: "heart", label: "Heart", icon: Heart },
  { kind: "arrow", label: "Arrow", icon: ArrowRight },
];

const ROW =
  "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-ink-700 transition hover:bg-ink-900/[0.05] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900 pointer-coarse:min-h-11";

export function AddElementMenu({ pageId }: { pageId: string | undefined }) {
  const { addText, addShape } = useStudio();
  return (
    <Popover
      align="start"
      panelClassName="w-60 p-1.5"
      trigger={(open) => (
        <span
          title="Add text, a bubble or a shape"
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-full pr-3 pl-2.5 font-display text-sm font-medium transition group-focus-visible:outline-2 group-focus-visible:outline-ink-900 pointer-coarse:h-11",
            !pageId && "pointer-events-none opacity-35",
            open ? "bg-ink-900/[0.08] text-ink-900" : "text-ink-700 hover:bg-ink-900/[0.06] hover:text-ink-900",
          )}
        >
          <Plus className={cn("size-4 transition-transform duration-200", open && "rotate-45")} aria-hidden />
          Add
        </span>
      )}
    >
      {(close) =>
        pageId ? (
          <div className="space-y-1">
            <button
              type="button"
              className={ROW}
              onClick={() => {
                addText(pageId);
                close();
              }}
            >
              <Type className="size-4 text-brand-600" aria-hidden />
              <span className="min-w-0 flex-1">Text</span>
              <kbd className="font-sans text-xs text-ink-400 pointer-coarse:hidden">T</kbd>
            </button>
            <div role="group" aria-label="Bubbles">
              {BUBBLES.map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  className={ROW}
                  onClick={() => {
                    addShape(pageId, item.kind);
                    close();
                  }}
                >
                  <item.icon className="size-4 text-magic-500" aria-hidden />
                  {item.label}
                </button>
              ))}
            </div>
            <div className="border-t border-ink-900/6 px-2.5 pt-2 pb-1">
              <p className="text-xs font-medium text-ink-500">Shapes</p>
              <div role="group" aria-label="Shapes" className="mt-1.5 grid grid-cols-6 gap-1">
                {SHAPES.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    onClick={() => {
                      addShape(pageId, item.kind);
                      close();
                    }}
                    className="flex aspect-square items-center justify-center rounded-xl text-ink-600 transition hover:bg-ink-900/[0.06] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900 pointer-coarse:min-h-11"
                  >
                    <item.icon className="size-4" aria-hidden />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null
      }
    </Popover>
  );
}
