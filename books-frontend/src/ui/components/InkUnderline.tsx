"use client";

import { useRef, type RefObject } from "react";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";

/**
 * The brand's "where you are" mark: a hand-inked coral underline. It inks
 * itself in under the first word it marks, then glides between words (GSAP
 * `quickTo` on x/width) while staying drawn, and fades when nothing is marked.
 * Used by the marketing links and the studio's book tabs.
 *
 * `selector` finds the element to underline inside `container` (null = none).
 * `container` must be positioned; scrolling inside it is accounted for.
 */
export function useInkUnderline(
  container: RefObject<HTMLElement | null>,
  selector: string | null,
) {
  const markRef = useRef<HTMLSpanElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const glide = useRef<{ x: gsap.QuickToFunc; width: gsap.QuickToFunc } | null>(null);
  const draw = useRef<gsap.core.Tween | null>(null);
  const fade = useRef<gsap.core.Tween | null>(null);
  const shown = useRef(false);
  const selectorRef = useRef(selector);

  const ro = useRef<ResizeObserver | null>(null);
  /** The mark element the glide tweens were built for (rows can remount). */
  const glideFor = useRef<HTMLSpanElement | null>(null);

  // Layout-based (offsetLeft chain), so transforms on a tab — e.g. a new tab
  // flying in — never skew the mark, and scrolling inside the row is moot.
  const measure = (target: HTMLElement) => {
    const box = container.current!;
    let x = 0;
    let el: HTMLElement | null = target;
    while (el && el !== box) {
      x += el.offsetLeft;
      el = el.offsetParent as HTMLElement | null;
    }
    if (el !== box) {
      const outer = box.getBoundingClientRect();
      x = target.getBoundingClientRect().left - outer.left + box.scrollLeft;
    }
    return { x, width: target.offsetWidth };
  };

  // Disconnect the observer when the host unmounts. useGSAP also reverts the
  // glide tweens then, so forget them: a remount (Strict Mode, HMR) inks in afresh.
  useGSAP(
    () => () => {
      ro.current?.disconnect();
      glide.current = null;
      glideFor.current = null;
      shown.current = false;
    },
    [],
  );

  useGSAP(
    () => {
      selectorRef.current = selector;
      const box = container.current;
      const mark = markRef.current;
      const path = pathRef.current;
      if (!box || !mark || !path) return;
      const reduce = prefersReducedMotion();

      // Set up on first use (the host may render the row later than itself):
      // `quickTo` retargets one running tween instead of stacking new ones.
      if (!glide.current || glideFor.current !== mark) {
        ro.current?.disconnect();
        glideFor.current = mark;
        shown.current = false;
        glide.current = {
          x: gsap.quickTo(mark, "x", { duration: 0.35, ease: "power3.out" }),
          width: gsap.quickTo(mark, "width", { duration: 0.35, ease: "power3.out" }),
        };
        // Stay glued to the word when the row reflows, without re-inking.
        ro.current = new ResizeObserver(() => {
          const sel = selectorRef.current;
          const t = sel ? box.querySelector<HTMLElement>(sel) : null;
          if (!t || !glide.current) return;
          const m = measure(t);
          if (markRef.current) gsap.set(markRef.current, { x: m.x, width: m.width });
        });
        ro.current.observe(box);
      }

      const target = selector ? box.querySelector<HTMLElement>(selector) : null;
      fade.current?.kill();

      if (!target) {
        // Small delay so brushing past the edge of a row doesn't flicker.
        fade.current = gsap.to(mark, {
          autoAlpha: 0,
          duration: reduce ? 0 : 0.18,
          delay: reduce ? 0 : 0.12,
          onComplete: () => {
            shown.current = false;
          },
        });
        return;
      }

      const { x, width } = measure(target);
      if (!shown.current || reduce) {
        // Appearing: place it at once (no frame needed), then ink it in.
        shown.current = true;
        gsap.set(mark, { x, width, autoAlpha: 1 });
        draw.current?.kill();
        draw.current = gsap.fromTo(
          path,
          { strokeDashoffset: reduce ? 0 : 1 },
          { strokeDashoffset: 0, duration: reduce ? 0 : 0.45, ease: "power2.out" },
        );
      } else {
        gsap.set(mark, { autoAlpha: 1 });
        glide.current.x(x);
        glide.current.width(width);
      }
    },
    { dependencies: [selector], scope: container },
  );

  return { markRef, pathRef };
}

/** The underline itself; place it inside the positioned container. */
export function InkUnderline({
  markRef,
  pathRef,
  className,
}: {
  markRef: RefObject<HTMLSpanElement | null>;
  pathRef: RefObject<SVGPathElement | null>;
  className?: string;
}) {
  return (
    <span
      ref={markRef}
      aria-hidden
      className={cn("pointer-events-none invisible absolute bottom-0.5 left-0 h-2 w-0 opacity-0", className)}
    >
      <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="h-full w-full overflow-visible">
        <path
          ref={pathRef}
          d="M1.5 5.2 C 18 2.6, 34 6.4, 52 4.4 S 84 2.8, 98.5 4.6"
          pathLength={1}
          fill="none"
          stroke="var(--color-brand-600)"
          strokeWidth={2.25}
          strokeLinecap="round"
          strokeDasharray={1}
          strokeDashoffset={1}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </span>
  );
}
