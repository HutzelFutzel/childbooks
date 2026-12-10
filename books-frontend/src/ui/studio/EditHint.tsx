"use client";

/**
 * The first time someone opens Edit: one short card that says how it works, then never again.
 * Click (tap) anything on the page to change it, right-click for more, or ask in the chat.
 * It goes with "Got it", or by itself once they have selected something on the page: they
 * found out. Kept in this browser (a display preference, like the page strip's width).
 *
 * Motion (docs/MOTION.md): it rises in once the book has settled, and fades away.
 */
import { useEffect, useRef, useState } from "react";
import { MousePointerClick } from "lucide-react";
import { Button } from "../components/Button";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { DURATION, GSAP_EASE, GSAP_EASE_EXIT } from "../guide/motion";
import { useStudio } from "./StudioContext";

const SEEN_KEY = "childbooks.editHintSeen";

function seen(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

function remember(): void {
  try {
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Private mode: it shows again next time, which is harmless.
  }
}

export function EditHint({ touch }: { touch: boolean }) {
  const { selection } = useStudio();
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);

  useEffect(() => {
    if (!seen()) setOpen(true);
  }, []);

  const dismiss = () => {
    if (leaving.current) return;
    leaving.current = true;
    remember();
    const el = card.current;
    if (!el || prefersReducedMotion()) {
      setOpen(false);
      return;
    }
    gsap.to(el, { opacity: 0, y: -6, duration: DURATION.base, ease: GSAP_EASE_EXIT, onComplete: () => setOpen(false) });
  };

  // Selecting something on the page is the lesson learned.
  const picked = selection.kind === "box" || selection.kind === "shape" || selection.kind === "image";
  useEffect(() => {
    if (open && picked) dismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, open]);

  useGSAP(
    () => {
      if (!open || !card.current) return;
      const reduce = prefersReducedMotion();
      gsap.from(card.current, {
        opacity: 0,
        y: reduce ? 0 : 10,
        duration: DURATION.slow,
        ease: GSAP_EASE,
        // After the book has travelled in and the tools have arrived.
        delay: reduce ? 0 : DURATION.travel + DURATION.base,
      });
    },
    { dependencies: [open] },
  );

  if (!open) return null;
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center">
      <div
        ref={card}
        role="status"
        className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-full bg-white/95 py-1.5 pr-1.5 pl-2 shadow-lifted ring-1 ring-ink-900/8 backdrop-blur-md"
      >
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
          <MousePointerClick className="size-4" />
        </span>
        <p className="min-w-0 text-sm leading-snug text-ink-700">
          <span className="font-medium text-ink-900">{touch ? "Tap" : "Click"} anything on the page to change it.</span>{" "}
          {touch ? "Or ask in the chat." : "Right-click for more, press ? for shortcuts, or ask in the chat."}
        </p>
        <Button size="xs" variant="subtle" className="shrink-0" onClick={dismiss}>
          Got it
        </Button>
      </div>
    </div>
  );
}
