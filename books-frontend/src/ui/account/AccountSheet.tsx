"use client";

import { useRef } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";

/**
 * One chapter of the account, set on a sheet of paper with a second sheet
 * peeking out beneath it. Each time the chapter changes the page turns: the
 * new sheet swings in from its spine edge, the title rises word by word out of
 * its line, and the body settles in after it.
 */
export function AccountSheet({
  chapterKey,
  numeral,
  title,
  lede,
  children,
}: {
  /** Changing this plays the page turn. */
  chapterKey: string;
  numeral: string;
  title: string;
  lede: string;
  children: React.ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const words = title.split(" ");

  useGSAP(
    () => {
      const root = rootRef.current;
      if (!root) return;
      const sheet = root.querySelector<HTMLElement>("[data-sheet]");
      const under = root.querySelector<HTMLElement>("[data-sheet-under]");
      const titleWords = root.querySelectorAll<HTMLElement>("[data-sheet-word]");
      const body = root.querySelector<HTMLElement>("[data-sheet-body]");
      // Content components render one wrapper; stagger the blocks inside it.
      const inner = body?.children.length === 1 ? body.firstElementChild : body;
      const blocks = inner ? Array.from(inner.children) : [];

      if (prefersReducedMotion()) {
        gsap.from(sheet, { autoAlpha: 0, duration: 0.2 });
        return;
      }

      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.fromTo(
        sheet,
        { rotateY: -14, x: 36, autoAlpha: 0, transformPerspective: 1800, transformOrigin: "0% 50%" },
        { rotateY: 0, x: 0, autoAlpha: 1, duration: 0.75, clearProps: "transform" },
        0,
      )
        .fromTo(under, { rotate: 0, x: 0 }, { rotate: 1.4, x: 4, duration: 0.3, ease: "power2.out", yoyo: true, repeat: 1 }, 0)
        .from("[data-sheet-kicker]", { y: 10, autoAlpha: 0, duration: 0.45 }, 0.18)
        .from(titleWords, { yPercent: 115, duration: 0.7, stagger: 0.06 }, 0.22)
        .from("[data-sheet-lede]", { y: 10, autoAlpha: 0, duration: 0.5 }, 0.4)
        .from(blocks, { y: 18, autoAlpha: 0, duration: 0.55, stagger: 0.06, clearProps: "transform,opacity,visibility" }, 0.48);
    },
    { dependencies: [chapterKey], scope: rootRef },
  );

  return (
    <div ref={rootRef} className="relative [perspective:1800px]">
      <div
        data-sheet-under
        aria-hidden
        className="absolute inset-0 translate-x-2 translate-y-2 rounded-[6px_24px_24px_6px] border border-[#ece4d6] bg-[#f6f1e8] sm:translate-x-2.5 sm:translate-y-2.5"
      />
      <article
        data-sheet
        className="relative rounded-[6px_24px_24px_6px] border border-[#ece4d6] bg-white px-5 pt-7 pb-8 shadow-[0_1px_2px_rgba(20,22,58,0.04),0_28px_56px_-28px_color-mix(in_srgb,var(--color-brand-600)_28%,transparent)] sm:px-10 sm:pt-10 sm:pb-11 lg:px-12"
      >
        {/* A faint spine shadow along the bound edge. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 w-6 rounded-l-[6px] bg-gradient-to-r from-[#14163a]/[0.04] to-transparent"
        />
        <header>
          <p data-sheet-kicker className="text-xs font-semibold tracking-[0.16em] text-brand-600 uppercase">
            Chapter {numeral}
          </p>
          <h1 className="mt-2 font-editorial text-[2rem] leading-[1.1] font-semibold tracking-[-0.015em] text-ink-900 sm:text-[2.6rem]">
            {words.map((word, i) => (
              <span key={`${word}-${i}`} className="inline-block overflow-hidden pb-1 align-bottom">
                <span data-sheet-word className="inline-block">
                  {word}
                  {i < words.length - 1 ? " " : ""}
                </span>
              </span>
            ))}
          </h1>
          <p data-sheet-lede className="mt-2 max-w-xl text-[15px] leading-relaxed text-ink-500">
            {lede}
          </p>
        </header>
        <div data-sheet-body className="mt-8 border-t border-ink-100 pt-8">
          {children}
        </div>
      </article>
    </div>
  );
}
