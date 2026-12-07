"use client";

/**
 * Visual pieces shared by the checkout stage and its two screens (print and
 * ebook): the drawn checkmark, the spot-lit cover plinth, the ticket
 * perforation, the storybook section numerals and the total's glow. All motion
 * is GSAP and skipped under `prefers-reduced-motion`.
 */
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/600-italic.css";
import "@fontsource/caveat/600.css";
import { useRef, type ReactNode } from "react";
import type { Project } from "../../core/types";
import { BookCover, bookCoverRatio } from "../components/BookCover";
import { CoverArt } from "../library/CoverArt";
import { projectFormat } from "../library/libraryLayout";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";


/**
 * A checkmark that draws itself in when it appears — for steps the customer
 * has just finished, so "done" is something that happens, not a state.
 */
export function DrawnCheck({ className }: { className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from("path", { drawSVG: "0%", duration: 0.45, ease: "power2.out" });
    },
    { scope: ref },
  );
  return (
    <svg ref={ref} viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The spot-lit plinth the book sits on in the summary: soft colour behind it,
 * a few twinkles, and the book floating gently above it. (The book leans
 * toward the pointer by itself: see `BookCover`.)
 */
export function CoverStage({ children, className }: { children: ReactNode; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.to("[data-twinkle]", {
        scale: 1.25,
        autoAlpha: 0.35,
        duration: 1.6,
        ease: "sine.inOut",
        stagger: { each: 0.5, repeat: -1, yoyo: true },
      });
      gsap.to("[data-float]", { y: -6, duration: 2.8, ease: "sine.inOut", repeat: -1, yoyo: true });
    },
    { scope: root },
  );
  return (
    <div
      ref={root}
      className={cn(
        "relative isolate overflow-hidden bg-linear-to-b from-brand-50 via-paper-100 to-white",
        className,
      )}
    >
      <div aria-hidden className="bg-grid absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      <div aria-hidden className="absolute -left-10 top-6 size-40 rounded-full bg-accent-200/50 blur-3xl" />
      <div aria-hidden className="absolute -right-8 bottom-0 size-44 rounded-full bg-brand-200/50 blur-3xl" />
      <Twinkle className="left-[14%] top-[18%] size-3 text-accent-400" />
      <Twinkle className="right-[16%] top-[30%] size-2.5 text-brand-400" />
      <Twinkle className="bottom-[22%] left-[22%] size-2 text-magic-400" />
      <div className="relative">
        <div data-float>
          {children}
        </div>
      </div>
    </div>
  );
}

function Twinkle({ className }: { className: string }) {
  return (
    <svg data-twinkle viewBox="0 0 24 24" aria-hidden className={cn("absolute", className)}>
      <path d="M12 0c.6 6.4 5.6 11.4 12 12-6.4.6-11.4 5.6-12 12-.6-6.4-5.6-11.4-12-12C6.4 11.4 11.4 6.4 12 0z" fill="currentColor" />
    </svg>
  );
}

/**
 * The perforation of a ticket: where the "what you're getting" half of the
 * summary tears off from the "what you pay" half.
 */
export function TearLine({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("relative -mx-5 my-1 h-5", className)}>
      <span className="absolute -left-2.5 top-0 size-5 rounded-full bg-canvas ring-1 ring-inset ring-ink-100 [clip-path:inset(0_0_0_50%)]" />
      <span className="absolute -right-2.5 top-0 size-5 rounded-full bg-canvas ring-1 ring-inset ring-ink-100 [clip-path:inset(0_50%_0_0)]" />
      <span className="absolute inset-x-5 top-1/2 border-t-2 border-dashed border-ink-100" />
    </div>
  );
}

/** Numbered section mark in the storybook serif: "01", "02". */
export function SectionNumeral({ n, done }: { n: number; done?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex size-11 shrink-0 items-center justify-center rounded-2xl font-editorial text-lg font-semibold italic transition-colors duration-500",
        done ? "bg-brand-500 text-white shadow-soft" : "bg-paper-200 text-ink-700 ring-1 ring-inset ring-paper-400",
      )}
    >
      {done ? <DrawnCheck className="size-5" /> : String(n).padStart(2, "0")}
    </span>
  );
}

/**
 * Wraps a total so a change to it is noticed: a warm glow behind the figure and
 * a small bump, after the digits themselves have rolled to the new amount.
 */
export function PricePulse({ value, children, className }: { value: number; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useRef<number | null>(null);
  useGSAP(
    () => {
      const before = seen.current;
      seen.current = value;
      if (before == null || before === value || prefersReducedMotion() || !ref.current) return;
      gsap
        .timeline()
        .fromTo(
          ref.current,
          { backgroundColor: "color-mix(in srgb, var(--color-accent-200) 70%, transparent)", scale: 1.06 },
          { backgroundColor: "rgba(255,255,255,0)", scale: 1, duration: 0.9, ease: "power2.out", clearProps: "backgroundColor,transform" },
        );
    },
    { dependencies: [value] },
  );
  return (
    <span ref={ref} className={cn("-mx-1.5 inline-block rounded-lg px-1.5", className)}>
      {children}
    </span>
  );
}

/**
 * The book being bought, as the library shows it: the same front-on hardcover
 * (`BookCover`) dressed in its real cover, or the stamped cloth binding until
 * the cover is drawn. `width` is the board's width in CSS px; the height follows
 * the book's format.
 */
export function CheckoutCover({
  project,
  width,
  interactive = true,
  className,
}: {
  project: Project;
  width: number;
  interactive?: boolean;
  className?: string;
}) {
  const format = projectFormat(project);
  return (
    <div className={cn("mx-auto", className)} style={{ width }}>
      <BookCover format={format} interactive={interactive} media={<CoverArt project={project} format={format} />} />
    </div>
  );
}

/**
 * The cover on a screen, edge to edge with no boards — for the tablet in the
 * digital-edition stage. Same art and fallback as {@link CheckoutCover}.
 */
export function ScreenCover({ project, width }: { project: Project; width: number }) {
  const format = projectFormat(project);
  return (
    // A size container, as BookCover is: the cloth fallback sizes its lettering in `cqw`.
    <div className="relative overflow-hidden [container-type:inline-size]" style={{ width, aspectRatio: bookCoverRatio(format) }}>
      <CoverArt project={project} format={format} />
    </div>
  );
}
