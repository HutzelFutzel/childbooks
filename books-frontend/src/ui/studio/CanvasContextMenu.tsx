"use client";

/**
 * The right-click menu on a page in Edit mode, as in any page editor. Right-clicking selects
 * what is under the pointer (the canvas does that on any button), and the menu offers what
 * can be done to it: cut, copy, paste, duplicate, its place in the stack, delete. On the
 * page itself: paste, add text or a bubble, and the page card's tabs.
 *
 * Every entry is also somewhere else (the element's toolbar, the Add menu, the page card,
 * a shortcut), so the menu is a quicker way, never the only one. Keyboard: arrows move,
 * Enter chooses, Escape closes. Motion: it opens from the pointer, fast (docs/MOTION.md).
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Copy,
  CopyPlus,
  Droplet,
  FileText,
  Layers,
  MessageCircle,
  Scissors,
  Trash2,
  Type,
} from "lucide-react";
import { gsap, prefersReducedMotion } from "../lib/gsap";
import { cn } from "../lib/cn";
import { DURATION, GSAP_EASE } from "../guide/motion";
import { useStudio } from "./StudioContext";
import { useStudioPanelStore } from "./studioPanelStore";

const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

interface Item {
  label: string;
  icon: typeof Copy;
  keys?: string;
  disabled?: boolean;
  danger?: boolean;
  run: () => void;
}

type Group = Item[];

/** The element a selection names, if it names one. */
function elementOf(selection: ReturnType<typeof useStudio>["selection"]): { pageId: string; id: string } | null {
  if (selection.kind === "box") return { pageId: selection.pageId, id: selection.boxId };
  if (selection.kind === "shape") return { pageId: selection.pageId, id: selection.shapeId };
  if (selection.kind === "image") return { pageId: selection.pageId, id: selection.imageId };
  return null;
}

/**
 * Listens for right-clicks on the page surfaces inside `scope` and shows the menu there.
 * `pageId` is the page the card is about, for entries on the page itself.
 */
export function CanvasContextMenu({ scope, pageId }: { scope: React.RefObject<HTMLElement | null>; pageId: string | undefined }) {
  const studio = useStudio();
  const openToolPanel = useStudioPanelStore((s) => s.openToolPanel);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const live = useRef(studio);
  live.current = studio;
  const page = useRef(pageId);
  page.current = pageId;

  useEffect(() => {
    const el = scope.current;
    if (!el) return;
    const onMenu = (event: MouseEvent) => {
      if (!(event.target as HTMLElement | null)?.closest("[data-editor-surface]")) return;
      event.preventDefault();
      const { clientX: x, clientY: y } = event;
      // The canvas selected what is under the pointer on mousedown: let that land first.
      requestAnimationFrame(() => setAt({ x, y }));
    };
    el.addEventListener("contextmenu", onMenu);
    return () => el.removeEventListener("contextmenu", onMenu);
  }, [scope]);

  if (!at) return null;
  const s = live.current;
  const element = elementOf(s.selection);
  const onPage = element?.pageId ?? (s.selection.kind === "page" ? s.selection.pageId : page.current);

  const groups: Group[] = element
    ? [
        [
          { label: "Cut", icon: Scissors, keys: `${MOD}X`, run: s.cutSelection },
          { label: "Copy", icon: Copy, keys: `${MOD}C`, run: s.copySelection },
          { label: "Paste", icon: Clipboard, keys: `${MOD}V`, disabled: !s.hasClipboard, run: s.pasteSelection },
          { label: "Duplicate", icon: CopyPlus, keys: `${MOD}D`, run: s.duplicateSelected },
        ],
        [
          { label: "Bring to front", icon: ArrowUpToLine, run: () => s.sendLayerToEdge(element.pageId, element.id, "front") },
          { label: "Bring forward", icon: ChevronUp, run: () => s.moveLayer(element.pageId, element.id, 1) },
          { label: "Send backward", icon: ChevronDown, run: () => s.moveLayer(element.pageId, element.id, -1) },
          { label: "Send to back", icon: ArrowDownToLine, run: () => s.sendLayerToEdge(element.pageId, element.id, "back") },
        ],
        [{ label: "Delete", icon: Trash2, keys: "⌫", danger: true, run: s.deleteSelected }],
      ]
    : onPage
      ? [
          [
            { label: "Paste", icon: Clipboard, keys: `${MOD}V`, disabled: !s.hasClipboard, run: s.pasteSelection },
            { label: "Add text", icon: Type, keys: "T", run: () => s.addText(onPage) },
            { label: "Add speech bubble", icon: MessageCircle, run: () => s.addShape(onPage, "bubble-round") },
          ],
          [
            { label: "Page details", icon: FileText, run: () => openToolPanel("page") },
            { label: "Layers", icon: Layers, run: () => openToolPanel("layers") },
            { label: "Background", icon: Droplet, run: () => openToolPanel("color") },
          ],
        ]
      : [];
  if (groups.length === 0) return null;

  return createPortal(<MenuPanel at={at} groups={groups} onClose={() => setAt(null)} />, document.body);
}

function MenuPanel({ at, groups, onClose }: { at: { x: number; y: number }; groups: Group[]; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; origin: string } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Open at the pointer, kept on screen: it flips to the other side of the pointer near an edge.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const flipX = at.x + w + 8 > window.innerWidth;
    const flipY = at.y + h + 8 > window.innerHeight;
    setPlace({
      left: Math.max(8, flipX ? at.x - w : at.x),
      top: Math.max(8, flipY ? at.y - h : at.y),
      origin: `${flipX ? "right" : "left"} ${flipY ? "bottom" : "top"}`,
    });
  }, [at]);

  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || !place) return;
    el.querySelector<HTMLButtonElement>("[role=menuitem]:not(:disabled)")?.focus({ preventScroll: true });
    const reduce = prefersReducedMotion();
    const tween = gsap.fromTo(
      el,
      { opacity: 0, scale: reduce ? 1 : 0.96 },
      { opacity: 1, scale: 1, duration: DURATION.fast, ease: GSAP_EASE, transformOrigin: place.origin },
    );
    return () => {
      tween.kill();
    };
  }, [place]);

  useEffect(() => {
    const close = () => closeRef.current();
    const onDown = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      const items = [...(panel.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? [])];
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const move = (to: number) => {
        event.preventDefault();
        event.stopPropagation();
        items[(to + items.length) % items.length]?.focus();
      };
      if (event.key === "ArrowDown") return move(at + 1);
      if (event.key === "ArrowUp") return move(at - 1);
      if (event.key === "Home") return move(0);
      if (event.key === "End") return move(items.length - 1);
      if (event.key === "Enter" || event.key === " ") return;
      // Escape, Tab or any other key: the menu goes, and nothing else hears Escape.
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      close();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", close);
    window.addEventListener("wheel", close, { passive: true });
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("wheel", close);
      window.removeEventListener("blur", close);
    };
  }, []);

  return (
    <div
      ref={panel}
      role="menu"
      aria-label="Page actions"
      onContextMenu={(event) => event.preventDefault()}
      style={{ left: place?.left ?? at.x, top: place?.top ?? at.y, opacity: 0 }}
      className="fixed z-[70] w-56 rounded-2xl bg-white/95 p-1.5 shadow-lifted ring-1 ring-ink-900/8 backdrop-blur-md"
    >
      {groups.map((group, index) => (
        <div key={index} role="group" className={cn(index > 0 && "mt-1 border-t border-ink-900/6 pt-1")}>
          {group.map((item) => (
            <MenuItem key={item.label} item={item} onDone={onClose} />
          ))}
        </div>
      ))}
    </div>
  );
}

function MenuItem({ item, onDone }: { item: Item; onDone: () => void }): ReactNode {
  const Icon = item.icon;
  return (
    <button
      type="button"
      role="menuitem"
      disabled={item.disabled}
      onClick={() => {
        onDone();
        item.run();
      }}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-sm outline-none transition disabled:pointer-events-none disabled:opacity-35 pointer-coarse:min-h-11",
        item.danger
          ? "text-danger-600 hover:bg-danger-50 focus-visible:bg-danger-50"
          : "text-ink-700 hover:bg-ink-900/[0.05] hover:text-ink-900 focus-visible:bg-ink-900/[0.06] focus-visible:text-ink-900",
      )}
    >
      <Icon className={cn("size-4 shrink-0", item.danger ? "text-danger-500" : "text-ink-400")} aria-hidden />
      <span className="min-w-0 flex-1">{item.label}</span>
      {item.keys && <kbd className="font-sans text-xs text-ink-400">{item.keys}</kbd>}
    </button>
  );
}
