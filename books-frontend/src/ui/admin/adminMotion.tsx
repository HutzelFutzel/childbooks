"use client";

/**
 * The admin's motion system: one set of timings and one easing, and a few
 * small GSAP helpers built on them. Motion here only explains a change (data
 * arrived, a panel opened, a value moved) — it never blocks input, never
 * bounces, and never runs on a timer.
 *
 *   - Durations: 140 ms (fast) / 200 ms (base) / 280 ms (slow); compact
 *     density runs them 20% quicker.
 *   - Movement: 6 px at most; fades instead of zooms.
 *   - `prefers-reduced-motion: reduce`: every helper jumps to its end state.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { gsap, prefersReducedMotion } from "../lib/gsap";

export const MOTION = {
  fast: 0.14,
  base: 0.2,
  slow: 0.28,
  ease: "power2.out",
  easeInOut: "power2.inOut",
  stagger: 0.03,
  shift: 6,
} as const;

/** 0 with reduced motion, 0.8 in compact density, otherwise 1. */
export function motionScale(): number {
  if (typeof window === "undefined" || prefersReducedMotion()) return 0;
  return document.body.classList.contains("admin-compact") ? 0.8 : 1;
}

export const motionOn = (): boolean => motionScale() > 0;

/** A duration from MOTION, scaled for density. */
export const dur = (seconds: number): number => seconds * motionScale();

// Inline styles GSAP leaves behind must not override the element's own
// (React-owned) styles once a tween ends: clear only what was animated.
const CLEAR_FADE = "opacity,visibility,transform";

/** Fade `targets` up into place, a few ms apart. */
export function revealIn(targets: Element | Element[], opts: { stagger?: number; shift?: number } = {}) {
  if (!motionOn()) return;
  gsap.fromTo(
    targets,
    { autoAlpha: 0, y: opts.shift ?? MOTION.shift },
    {
      autoAlpha: 1,
      y: 0,
      duration: dur(MOTION.base),
      ease: MOTION.ease,
      stagger: dur(opts.stagger ?? MOTION.stagger),
      clearProps: CLEAR_FADE,
      overwrite: "auto",
    },
  );
}

/** The parts of a freshly shown page worth staggering: its first-level blocks, else itself. */
function revealTargets(el: Element): Element[] {
  const kids = [...el.children].filter((c) => !(c as HTMLElement).hidden);
  return kids.length >= 2 ? kids.slice(0, 8) : [el];
}

const isLoader = (node: Node): boolean =>
  node instanceof HTMLElement && (node.matches("[data-admin-loading]") || node.querySelector("[data-admin-loading]") !== null);

/**
 * The page body: fades its content up when it mounts (give it `key={page}` so
 * each page arrives), and fades in whatever replaces a loading placeholder
 * (`data-admin-loading`) anywhere inside it. Ordinary edits never animate.
 */
export function PageReveal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const first = ref.current?.firstElementChild;
    if (first && !isLoader(first)) revealIn(revealTargets(first));
  }, []);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const observer = new MutationObserver((records) => {
      // React removes a placeholder and inserts the content as separate
      // records (Suspense, lazy tabs), so judge the whole batch together.
      if (!records.some((r) => [...r.removedNodes].some(isLoader))) return;
      const added = records
        .flatMap((r) => [...r.addedNodes])
        .filter((n): n is HTMLElement => n instanceof HTMLElement && n.isConnected && !isLoader(n));
      const top = added.filter((el) => !added.some((other) => other !== el && other.contains(el)));
      if (top.length === 1) revealIn(revealTargets(top[0]!));
      else if (top.length > 1) revealIn(top.slice(0, 8));
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return <div ref={ref}>{children}</div>;
}

/** Fade `ref` in again each time `key` changes (not on first render). */
export function useRevealOnChange(ref: React.RefObject<HTMLElement | null>, key: unknown) {
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (ref.current) revealIn(ref.current, { shift: 4 });
  }, [key, ref]);
}

/**
 * Opens and closes its children by animating height. Children stay mounted
 * while closing, then unmount, so nothing inside keeps running when hidden.
 */
export function Collapse({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const first = useRef(true);

  if (open && !mounted) setMounted(true);

  useLayoutEffect(() => {
    const el = ref.current;
    if (first.current) {
      first.current = false;
      return;
    }
    if (!el) return;
    gsap.killTweensOf(el);
    if (!motionOn()) {
      if (!open) setMounted(false);
      return;
    }
    if (open) {
      gsap.fromTo(
        el,
        { height: 0, opacity: 0, overflow: "hidden" },
        {
          height: "auto",
          opacity: 1,
          duration: dur(MOTION.base),
          ease: MOTION.ease,
          clearProps: "height,opacity,overflow",
        },
      );
    } else {
      gsap.to(el, {
        height: 0,
        opacity: 0,
        overflow: "hidden",
        duration: dur(MOTION.fast),
        ease: MOTION.easeInOut,
        onComplete: () => setMounted(false),
      });
    }
  }, [open]);

  if (!mounted) return null;
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

// ---- Count-up -----------------------------------------------------------------

interface ParsedNumber {
  value: number;
  prefix: string;
  suffix: string;
  decimals: number;
  group: string;
  decimal: string;
}

/** The first number in a formatted string ("$1,234.50", "12 orders", "1.234,5 €"). */
function parseNumber(text: string): ParsedNumber | null {
  const m = /\d[\d.,  ']*/.exec(text);
  if (!m) return null;
  let token = m[0].replace(/[.,  ']+$/, "");
  const start = m.index;
  const negative = text[start - 1] === "-" || text[start - 1] === "−";
  const seps = token.match(/[.,  ']/g) ?? [];
  let decimal = ".";
  let group = ",";
  let decimals = 0;
  if (seps.length) {
    const last = seps[seps.length - 1]!;
    const afterLast = token.length - token.lastIndexOf(last) - 1;
    const mixed = new Set(seps).size > 1;
    if (mixed || ((last === "." || last === ",") && seps.length === 1 && afterLast !== 3)) {
      decimal = last;
      decimals = afterLast;
      group = seps.find((s) => s !== last) ?? (last === "." ? "," : ".");
    } else {
      group = last;
      decimal = last === "." ? "," : ".";
    }
  }
  const digits = token.split(decimal);
  const intPart = digits[0]!.replace(/[^\d]/g, "");
  const fracPart = decimals ? digits[1]!.replace(/[^\d]/g, "") : "";
  const value = Number(`${intPart}${fracPart ? `.${fracPart}` : ""}`) * (negative ? -1 : 1);
  if (!Number.isFinite(value)) return null;
  token = m[0];
  return {
    value,
    prefix: text.slice(0, negative ? start - 1 : start),
    suffix: text.slice(start + token.length),
    decimals,
    group,
    decimal,
  };
}

function formatLike(n: number, p: ParsedNumber): string {
  const abs = Math.abs(n);
  const fixed = abs.toFixed(p.decimals);
  const [int, frac] = fixed.split(".");
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, p.group);
  return `${p.prefix}${n < 0 ? "-" : ""}${grouped}${frac ? `${p.decimal}${frac}` : ""}${p.suffix}`;
}

/**
 * Text whose number counts up when it first appears and to its new value when
 * it changes.
 * Text without a number, or an unchanged number, just updates. At rest the
 * exact given text is shown, so formatting is never approximated.
 */
export function CountUp({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef<number | null>(null);
  // React renders the first text once; later updates are written to the node,
  // so a running tween never fights React over the same text.
  const [initial] = useState(text);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const parsed = parseNumber(text);
    const from = last.current;
    last.current = parsed?.value ?? null;
    gsap.killTweensOf(el);
    // A number seen for the first time counts up from zero; afterwards from the last value.
    if (!parsed || !motionOn() || from === parsed.value) {
      el.textContent = text;
      return;
    }
    const counter = { n: from ?? 0 };
    gsap.to(counter, {
      n: parsed.value,
      duration: dur(0.6),
      ease: "power3.out",
      onUpdate: () => {
        el.textContent = formatLike(counter.n, parsed);
      },
      onComplete: () => {
        el.textContent = text;
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  return (
    <span ref={ref} className={className}>
      {initial}
    </span>
  );
}

// ---- Lists whose rows come and go ---------------------------------------------

/**
 * Renders `items`, animating rows that appear (after the first render) and
 * keeping rows that disappear long enough to fold them away.
 */
export function PresenceList<T>({
  items,
  getKey,
  render,
  className,
  itemClassName,
}: {
  items: T[];
  getKey: (item: T) => string;
  render: (item: T) => ReactNode;
  className?: string;
  itemClassName?: string;
}) {
  const [rows, setRows] = useState(() => items.map((item) => ({ item, key: getKey(item), leaving: false })));
  const nodes = useRef(new Map<string, HTMLLIElement>());
  const entering = useRef(new Set<string>());

  useEffect(() => {
    setRows((prev) => {
      const nextKeys = new Set(items.map(getKey));
      const merged = items.map((item) => ({ item, key: getKey(item), leaving: false }));
      prev.forEach((row, i) => {
        if (!nextKeys.has(row.key)) merged.splice(Math.min(i, merged.length), 0, { ...row, leaving: true });
      });
      const prevKeys = new Set(prev.map((r) => r.key));
      merged.forEach((r) => !prevKeys.has(r.key) && entering.current.add(r.key));
      return merged;
    });
    // `getKey` is expected to be stable in what it returns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  useLayoutEffect(() => {
    for (const row of rows) {
      const el = nodes.current.get(row.key);
      if (!el) continue;
      if (row.leaving && !el.dataset.leaving) {
        el.dataset.leaving = "1";
        const done = () => setRows((rs) => rs.filter((r) => r.key !== row.key));
        if (!motionOn()) done();
        else
          gsap.to(el, {
            height: 0,
            opacity: 0,
            overflow: "hidden",
            duration: dur(MOTION.base),
            ease: MOTION.easeInOut,
            onComplete: done,
          });
      } else if (entering.current.has(row.key)) {
        entering.current.delete(row.key);
        if (motionOn())
          gsap.fromTo(
            el,
            { height: 0, opacity: 0, overflow: "hidden" },
            { height: "auto", opacity: 1, duration: dur(MOTION.base), ease: MOTION.ease, clearProps: "height,opacity,overflow" },
          );
      }
    }
  }, [rows]);

  return (
    <ul className={className}>
      {rows.map((row) => (
        <li
          key={row.key}
          className={itemClassName}
          aria-hidden={row.leaving || undefined}
          ref={(el) => {
            if (el) nodes.current.set(row.key, el);
            else nodes.current.delete(row.key);
          }}
        >
          {render(row.item)}
        </li>
      ))}
    </ul>
  );
}

// ---- A highlight that glides to the active item --------------------------------

/**
 * Keeps `indicatorRef` over the element `findActive` returns, inside
 * `containerRef` (which must be the indicator's offset parent). It glides when
 * `key` changes and jumps on first show, resize, or when `instant` is set.
 */
export function useGlide({
  containerRef,
  indicatorRef,
  findActive,
  key,
  axis,
  instant = false,
  jumpKey,
}: {
  containerRef: React.RefObject<HTMLElement | null>;
  indicatorRef: React.RefObject<HTMLElement | null>;
  findActive: (container: HTMLElement) => HTMLElement | null;
  key: unknown;
  axis: "x" | "y";
  instant?: boolean;
  /** When this changes (e.g. new search results), jump instead of gliding. */
  jumpKey?: unknown;
}) {
  const lastJumpKey = useRef(jumpKey);
  const findRef = useRef(findActive);
  findRef.current = findActive;

  const place = (animate: boolean) => {
    const container = containerRef.current;
    const indicator = indicatorRef.current;
    if (!container || !indicator) return;
    const active = findRef.current(container);
    if (!active) {
      gsap.set(indicator, { autoAlpha: 0 });
      delete indicator.dataset.placed;
      return;
    }
    const vars =
      axis === "x"
        ? { x: active.offsetLeft, width: active.offsetWidth }
        : { y: active.offsetTop, height: active.offsetHeight };
    // Placement lives on the element: a remounted indicator (new page) jumps into place.
    const glide = animate && indicator.dataset.placed === "1" && motionOn();
    gsap.killTweensOf(indicator);
    if (glide) gsap.to(indicator, { ...vars, autoAlpha: 1, duration: dur(MOTION.fast), ease: MOTION.ease });
    else gsap.set(indicator, { ...vars, autoAlpha: 1 });
    indicator.dataset.placed = "1";
  };

  useLayoutEffect(() => {
    const jumped = lastJumpKey.current !== jumpKey;
    lastJumpKey.current = jumpKey;
    place(!instant && !jumped);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, instant, jumpKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => place(false));
    ro.observe(container);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** Scroll `container` so `el` sits mid-view, then call `done`. */
export function scrollToElement(container: HTMLElement, el: HTMLElement, done?: () => void) {
  const target =
    container.scrollTop +
    (el.getBoundingClientRect().top - container.getBoundingClientRect().top) -
    (container.clientHeight - el.offsetHeight) / 2;
  const y = Math.max(0, Math.min(target, container.scrollHeight - container.clientHeight));
  const distance = Math.abs(y - container.scrollTop);
  if (!motionOn() || distance < 4) {
    container.scrollTop = y;
    done?.();
    return;
  }
  gsap.to(container, {
    scrollTo: { y, autoKill: true },
    duration: dur(Math.min(0.6, 0.25 + distance / 4000)),
    ease: MOTION.easeInOut,
    onComplete: done,
    onInterrupt: done,
  });
}
