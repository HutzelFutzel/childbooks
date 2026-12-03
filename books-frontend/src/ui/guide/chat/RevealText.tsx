"use client";

/**
 * The guide's words arriving: a new line fades in word by word, quick enough
 * never to hold a parent up (the whole line lands within about a second). A
 * line from history, or any line with reduced motion, is simply there.
 */
import { useLayoutEffect, useMemo, useRef } from "react";
import { useReducedMotion } from "framer-motion";
import { gsap } from "../../lib/gsap";
import { DURATION, GSAP_EASE } from "../motion";

/** A line older than this when it mounts is history, not news. */
const FRESH_MS = 6_000;
const MAX_TOTAL_S = 1;
const PER_WORD_S = 0.035;

export function RevealText({ text, at, className }: { text: string; at: number; className?: string }) {
  const reduce = useReducedMotion() ?? false;
  const root = useRef<HTMLParagraphElement>(null);
  // Decided once, on mount: a re-render must never replay or cut the line.
  const fresh = useRef(Date.now() - at < FRESH_MS);
  const words = useMemo(() => text.split(/(\s+)/), [text]);
  const animate = fresh.current && !reduce;

  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !animate) return;
    const targets = el.querySelectorAll("[data-word]");
    const each = Math.min(PER_WORD_S, MAX_TOTAL_S / Math.max(1, targets.length));
    const tween = gsap.fromTo(
      targets,
      { opacity: 0, y: 3, filter: "blur(2px)" },
      { opacity: 1, y: 0, filter: "blur(0px)", duration: DURATION.base, ease: GSAP_EASE, stagger: each, clearProps: "all" },
    );
    return () => {
      tween.kill();
      gsap.set(targets, { clearProps: "all" });
    };
    // Only the first paint of this line animates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!animate) return <p className={className}>{text}</p>;
  return (
    <p ref={root} className={className}>
      {words.map((word, i) =>
        /^\s+$/.test(word) || !word ? (
          word
        ) : (
          <span key={i} data-word className="inline-block">
            {word}
          </span>
        ),
      )}
    </p>
  );
}
