"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { GSAP_BREAKPOINTS, ScrollTrigger, gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";

/**
 * Scroll choreography for the server-rendered parts of `/pricing`.
 *
 * The page's words are server HTML (so crawlers, answer engines and no-JS
 * readers get all of it); this wrapper only animates what's already there, by
 * data attribute:
 *
 * - `data-hero-word`    hero headline words rising out of their line
 * - `data-hero-fade`    hero copy fading up after the headline
 * - `data-leader`       the contents page's dotted leaders drawing across
 * - `data-numeral`      a chapter's roman numeral settling in
 * - `data-eyebrow-rule` the hairline after a section label drawing out
 * - `data-reveal`       anything else rising into view as it scrolls in
 * - `data-faq-item`     FAQ rows, staggered
 *
 * Desktop gets the full choreography; small screens get simple fades; reduced
 * motion gets nothing (everything is simply there).
 */
export function PricingMotion({ children, className }: { children: ReactNode; className?: string }) {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const all = <T extends Element = HTMLElement>(sel: string) => gsap.utils.toArray<T>(sel, el);
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        const hero = gsap.timeline({ defaults: { ease: "power4.out" } });
        hero
          .from(all("[data-hero-word]"), { yPercent: 110, rotate: 4, duration: 1, stagger: 0.06 })
          .from(all("[data-hero-fade]"), { autoAlpha: 0, y: 20, duration: 0.8, stagger: 0.1, ease: "power3.out" }, "-=0.6")
          .from(all("[data-leader]"), { scaleX: 0, duration: 0.9, stagger: 0.08, ease: "power3.inOut" }, "-=0.7");

        all("[data-numeral]").forEach((n) =>
          gsap.from(n, {
            autoAlpha: 0,
            scale: 0.6,
            rotate: -10,
            duration: 1.1,
            ease: "elastic.out(1, 0.6)",
            scrollTrigger: { trigger: n, start: "top 85%", once: true },
          }),
        );
        all("[data-eyebrow-rule]").forEach((rule) =>
          gsap.from(rule, {
            scaleX: 0,
            duration: 0.9,
            ease: "power3.out",
            scrollTrigger: { trigger: rule, start: "top 90%", once: true },
          }),
        );
        ScrollBatch(all("[data-reveal]"), 26);
        ScrollBatch(all("[data-faq-item]"), 28, 0.07);
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        gsap.from(all("[data-hero-word]"), { yPercent: 100, duration: 0.8, stagger: 0.04, ease: "power3.out" });
        gsap.from(all("[data-hero-fade]"), { autoAlpha: 0, y: 14, duration: 0.6, delay: 0.3, stagger: 0.08 });
        all("[data-reveal], [data-numeral]").forEach((r) =>
          gsap.from(r, {
            autoAlpha: 0,
            y: 18,
            duration: 0.6,
            ease: "power2.out",
            scrollTrigger: { trigger: r, start: "top 92%", once: true },
          }),
        );
      });
    },
    { scope: root },
  );

  // Every same-page link ("#memberships", the contents page, "Price a printed
  // book") glides to its section instead of jumping. One delegated listener,
  // so links added later — or inside client components — are covered too.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let tween: gsap.core.Tween | null = null;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
      const id = link ? decodeURIComponent(link.getAttribute("href")!.slice(1)) : "";
      const target = id ? document.getElementById(id) : null;
      if (!target) return;
      e.preventDefault();
      tween?.kill();
      // Honour the section's own scroll-margin (clears the sticky header).
      const offset = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
      const done = () => {
        history.replaceState(null, "", `#${id}`);
        focusTarget(target);
      };
      if (prefersReducedMotion()) {
        target.scrollIntoView({ behavior: "auto", block: "start" });
        done();
        return;
      }
      const distance = Math.abs(target.getBoundingClientRect().top - offset);
      tween = gsap.to(window, {
        scrollTo: { y: target, offsetY: offset, autoKill: true },
        duration: gsap.utils.clamp(0.6, 1.4, distance / 1800),
        ease: "power3.inOut",
        onComplete: done,
      });
    };
    el.addEventListener("click", onClick);
    return () => {
      el.removeEventListener("click", onClick);
      tween?.kill();
    };
  }, []);

  return (
    <div ref={root} className={className}>
      {children}
    </div>
  );
}

/** Rise elements in as they enter, staggering the ones that arrive together. */
function ScrollBatch(targets: HTMLElement[], y: number, stagger = 0.1) {
  if (targets.length === 0) return;
  gsap.set(targets, { autoAlpha: 0, y });
  ScrollTrigger.batch(targets, {
    start: "top 88%",
    once: true,
    onEnter: (batch) =>
      gsap.to(batch, { autoAlpha: 1, y: 0, duration: 0.8, stagger, ease: "power3.out", overwrite: true }),
  });
}

/**
 * Move keyboard focus to where the reader scrolled, without a second jump:
 * the control a target names in `data-scroll-focus` (the page slider), else
 * the target itself.
 */
function focusTarget(target: HTMLElement) {
  const selector = target.dataset.scrollFocus;
  const inner = selector ? target.querySelector<HTMLElement>(selector) : null;
  if (inner) {
    inner.focus({ preventScroll: true });
    return;
  }
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}
